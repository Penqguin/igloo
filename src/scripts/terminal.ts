import { themeNames } from '../themes';
import { navigate } from 'astro:transitions/client';
import { PENGUIN_ASCII, projects, windows } from '../navigation';

type Mode = 'NORMAL' | 'INSERT' | 'VISUAL';

const HISTORY_KEY = 'igloo:cmd-history';
const SCROLL_KEY = 'igloo:scroll-positions';
const SURFACE_KEY = 'igloo:surface';
const MAX_HISTORY = 40;

const COMMANDS = [
  { name: 'help', desc: 'Show commands and keybindings' },
  { name: 'ls', desc: 'List portfolio windows and projects' },
  { name: 'home', desc: 'Go to 1:home (/)' },
  { name: 'projects', desc: 'Go to 2:projects (/projects)' },
  { name: 'about', desc: 'Go to 3:about (/about)' },
  { name: 'photos', desc: 'Go to 4:photos (/photos)' },
  { name: 'notes', desc: 'Open notes.penqguin.com' },
  { name: 'neofetch', desc: 'Show system & portfolio summary' },
  { name: 'penguin', desc: 'Print ASCII penguin mascot' },
  { name: 'theme', desc: 'List colours or set theme [name|glass|solid]' },
  { name: 'github', desc: 'Show GitHub profile and repositories' },
  { name: 'whoami', desc: 'Show visitor info & portfolio identity' },
  { name: 'sudo', desc: 'Request elevated privileges' },
  { name: 'boot', desc: 'Replay skippable tmux attach sequence' },
  { name: 'clear', desc: 'Clear command output & search filter' },
  { name: 'pwd', desc: 'Print current portfolio window path' },
  { name: 'open', desc: 'Open a window or project (e.g. open pengwm)' },
  { name: 'cd', desc: 'Change window (e.g. cd projects)' },
];

const MODE_STYLE: Record<Mode, { bg: string; fg: string }> = {
  NORMAL: { bg: 'var(--color-penguin-blue)', fg: 'var(--color-penguin-black)' },
  INSERT: { bg: 'var(--color-penguin-green)', fg: 'var(--color-penguin-black)' },
  VISUAL: { bg: 'var(--color-penguin-br-magenta)', fg: 'var(--color-penguin-black)' },
};

let currentMode: Mode = 'NORMAL';
let currentSigil: ':' | '/' = ':';
let history: string[] = [];
let historyIdx = -1;
let draftInput = '';
let pendingG = false;
let pendingGTimer: number | undefined;
let bootTimers: number[] = [];
let activeFilter = '';
let initialized = false;
let lastFocusedBeforeHelp: HTMLElement | null = null;
let drawerCloseTimer: number | undefined;
let lastFocusedBeforeDrawer: HTMLElement | null = null;

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeSession(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function getCleanPath(urlPath = window.location.pathname): string {
  return urlPath.replace(/\/+$/, '') || '/';
}

function getDisplayPath(cleanPath: string): string {
  const match = windows.find((w) => w.href === cleanPath);
  if (match) return `~/${match.windowName}`;
  return `~${cleanPath}`;
}

function setMode(mode: Mode): void {
  currentMode = mode;
  document.documentElement.setAttribute('data-mode', mode);
  const badge = document.getElementById('tui-mode-badge');
  if (badge) {
    badge.textContent = mode;
    badge.style.backgroundColor = MODE_STYLE[mode].bg;
    badge.style.color = MODE_STYLE[mode].fg;
  }
  window.dispatchEvent(new CustomEvent('igloo:modechange', { detail: { mode } }));
}

function setSigil(sigil: ':' | '/'): void {
  currentSigil = sigil;
  const el = document.getElementById('tui-prompt-sigil');
  const input = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  if (el) {
    el.textContent = sigil;
    el.style.color = sigil === '/' ? 'var(--color-penguin-cyan)' : 'var(--color-penguin-orange)';
  }
  if (input) {
    input.placeholder =
      sigil === '/'
        ? 'filter projects, photos, or text...'
        : 'type help, ls, neofetch, projects, theme, /search...';
  }
}

function showPromptBar(open: boolean): void {
  const bar = document.getElementById('tui-prompt-bar');
  const toggle = document.getElementById('tui-prompt-toggle');
  if (!bar) return;
  if (open) {
    bar.classList.remove('hidden');
    bar.classList.add('flex');
    toggle?.setAttribute('aria-expanded', 'true');
  } else {
    bar.classList.add('hidden');
    bar.classList.remove('flex');
    toggle?.setAttribute('aria-expanded', 'false');
  }
}

function focusPrompt(sigil: ':' | '/', initialValue = ''): void {
  setSigil(sigil);
  showPromptBar(true);
  const input = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  if (!input) return;
  input.value = initialValue;
  input.focus();
  setMode('INSERT');
  renderSuggestions(initialValue);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showOutput(cmdLabel: string, html: string): void {
  const box = document.getElementById('tui-output');
  const cmdEl = document.getElementById('tui-output-cmd');
  const body = document.getElementById('tui-output-body');
  if (!box || !cmdEl || !body) return;
  cmdEl.textContent = cmdLabel;
  body.innerHTML = html;
  box.classList.remove('hidden');
  box.scrollTop = 0;
}

function hideOutput(): void {
  document.getElementById('tui-output')?.classList.add('hidden');
}

function hideSuggestions(): void {
  const el = document.getElementById('tui-suggest');
  if (el) {
    el.classList.add('hidden');
    el.innerHTML = '';
  }
}

function renderSuggestions(raw: string): void {
  const el = document.getElementById('tui-suggest');
  const input = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  if (!el || !input) return;

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || currentSigil === '/') {
    hideSuggestions();
    return;
  }

  let matches: Array<{ value: string; desc: string }> = [];
  if (raw.trimStart().toLowerCase().startsWith('theme ')) {
    matches = [...themeNames, 'glass', 'solid'].map(name => ({ value: 'theme ' + name, desc: 'Appearance' }))
      .filter(item => item.value.startsWith(trimmed));
  } else if (trimmed.startsWith('open ') || trimmed.startsWith('cd ')) {
    const [verb, rest = ''] = trimmed.split(/\s+/, 2);
    const pool = [
      ...windows.map((w) => ({ value: `${verb} ${w.windowName}`, desc: w.href })),
      ...projects.map((p) => ({ value: `${verb} ${p.name.toLowerCase()}`, desc: `project: ${p.title}` })),
    ];
    matches = pool
      .filter((item) => item.value.slice(verb.length + 1).includes(rest))
      .slice(0, 6);
  } else {
    matches = COMMANDS.filter((c) => c.name.startsWith(trimmed))
      .slice(0, 6)
      .map((c) => ({ value: c.name, desc: c.desc }));
  }

  if (matches.length === 0) {
    hideSuggestions();
    return;
  }

  el.innerHTML = matches
    .map(
      (m) =>
        `<button type="button" data-suggest="${escapeHtml(m.value)}" class="px-2 py-0.5 border border-penguin-border bg-penguin-bg text-penguin-fg hover:border-penguin-cyan hover:text-penguin-cyan cursor-pointer">
          <span class="text-penguin-orange">${escapeHtml(m.value)}</span>
          <span class="text-penguin-dim-text hidden sm:inline"> ${escapeHtml(m.desc)}</span>
        </button>`
    )
    .join('');
  el.classList.remove('hidden');

  el.querySelectorAll<HTMLButtonElement>('[data-suggest]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.suggest || '';
      input.value = val;
      hideSuggestions();
      executePrompt(val);
    });
  });
}

function currentTheme(): string {
  const name = document.documentElement.dataset.theme || '';
  return themeNames.includes(name) ? name : 'penguin';
}

function setTheme(name: string) {
  if (!themeNames.includes(name)) return;
  document.documentElement.dataset.theme = name;
  const picker = document.querySelector<HTMLSelectElement>('#theme-picker');
  if (picker) picker.value = name;
  const drawerCurrent = document.getElementById('tui-drawer-theme-current');
  if (drawerCurrent) drawerCurrent.textContent = name;
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
    const active = btn.dataset.themeChoice === name;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('border-penguin-cyan', active);
    btn.classList.toggle('text-penguin-cyan', active);
    btn.classList.toggle('font-bold', active);
    btn.classList.toggle('border-penguin-border/60', !active);
    btn.classList.toggle('text-penguin-muted', !active);
  });
  const hex = document.getElementById('theme-hex');
  if (hex) hex.textContent = getComputedStyle(document.documentElement).getPropertyValue('--color-penguin-bg').trim();
  try { localStorage.setItem('igloo:theme', name); } catch {}
}

document.addEventListener('astro:before-swap', (event) => {
  event.newDocument.documentElement.dataset.theme = currentTheme();
  event.newDocument.documentElement.setAttribute('data-surface', getSurface());
  event.newDocument.documentElement.setAttribute('data-mode', currentMode);
});
document.addEventListener('change', ({target}) => {
  if (target instanceof HTMLSelectElement && target.id === 'theme-picker') setTheme(target.value);
});

function getSurface(): 'glass' | 'solid' {
  return document.documentElement.getAttribute('data-surface') === 'solid' ? 'solid' : 'glass';
}

function setSurface(surface: 'glass' | 'solid'): void {
  document.documentElement.setAttribute('data-surface', surface);
  try {
    localStorage.setItem(SURFACE_KEY, surface);
  } catch {}
  document.querySelectorAll('#tui-surface-label, #theme-opacity').forEach(label => {
    label.textContent = surface === 'solid' ? '100%' : '90%';
  });
  const drawerLabel = document.getElementById('tui-drawer-surface-label');
  if (drawerLabel) {
    drawerLabel.textContent = surface === 'solid' ? 'solid (100%)' : 'glass (90%)';
  }
}

function applySearchFilter(query: string): number {
  activeFilter = query.trim().toLowerCase();
  const pill = document.getElementById('tui-filter-pill');
  if (pill) {
    if (activeFilter) {
      pill.textContent = `/${activeFilter} ×`;
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
      pill.textContent = '';
    }
  }

  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-searchable], [data-project-name], [data-photo-card]')
  );
  let matchCount = 0;
  for (const el of targets) {
    el.classList.remove('tui-search-dim', 'tui-search-match');
    if (!activeFilter) continue;
    const text = (el.textContent || '') + ' ' + (el.dataset.projectName || '') + ' ' + (el.dataset.searchable || '');
    if (text.toLowerCase().includes(activeFilter)) {
      el.classList.add('tui-search-match');
      matchCount++;
    } else {
      el.classList.add('tui-search-dim');
    }
  }
  return matchCount;
}

function updateActiveWindow(): void {
  const clean = getCleanPath();
  const pathEl = document.getElementById('tui-path');
  if (pathEl) pathEl.textContent = getDisplayPath(clean);

  const activeWin = windows.find((w) => (w.href === '/' ? clean === '/' : clean.startsWith(w.href)));
  const mobileWinEl = document.getElementById('tui-mobile-current-win');
  if (mobileWinEl) {
    mobileWinEl.textContent = activeWin ? `${activeWin.index}:${activeWin.windowName}` : clean.slice(1) || 'home';
  }

  document.querySelectorAll<HTMLAnchorElement>('.tmux-win-link').forEach((link) => {
    const href = getCleanPath(link.dataset.windowHref || '/');
    const active = href === '/' ? clean === '/' : clean.startsWith(href);
    const dot = link.querySelector('.tmux-win-dot');
    const isDrawerLink = link.dataset.drawerLink === 'true';
    if (active) {
      link.setAttribute('aria-current', 'page');
      link.classList.add('bg-penguin-bg', 'text-penguin-blue', 'font-bold');
      link.classList.remove('text-penguin-dim-text', 'text-penguin-fg');
      if (isDrawerLink) {
        link.classList.add('border-penguin-cyan/70');
        link.classList.remove('border-penguin-border/40');
      }
      dot?.classList.remove('hidden');
      dot?.classList.add('inline');
    } else {
      link.removeAttribute('aria-current');
      link.classList.remove('bg-penguin-bg', 'text-penguin-blue', 'font-bold');
      if (isDrawerLink) {
        link.classList.add('text-penguin-fg', 'border-penguin-border/40');
        link.classList.remove('border-penguin-cyan/70');
      } else {
        link.classList.add('text-penguin-dim-text');
      }
      dot?.classList.add('hidden');
      dot?.classList.remove('inline');
    }
  });
}

function updateScrollPct(): void {
  const el = document.getElementById('tui-scroll-pct');
  if (!el) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  if (max <= 8) {
    el.textContent = 'ALL';
    return;
  }
  const ratio = Math.max(0, Math.min(1, window.scrollY / max));
  if (ratio <= 0.01) el.textContent = 'TOP';
  else if (ratio >= 0.99) el.textContent = 'BOT';
  else el.textContent = `${Math.round(ratio * 100)}%`;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
}

function isDrawerOpen(): boolean {
  const drawer = document.getElementById('tui-mobile-drawer');
  return Boolean(drawer && !drawer.classList.contains('hidden'));
}

function setDrawerOpen(open: boolean, immediate = false): void {
  const drawer = document.getElementById('tui-mobile-drawer');
  const backdrop = document.getElementById('tui-drawer-backdrop');
  const panel = document.getElementById('tui-mobile-drawer-panel');
  const trigger = document.getElementById('tui-drawer-open');
  const closeBtn = document.getElementById('tui-drawer-close');
  if (!drawer || !backdrop || !panel) return;

  if (drawerCloseTimer !== undefined) {
    window.clearTimeout(drawerCloseTimer);
    drawerCloseTimer = undefined;
  }

  if (open) {
    if (drawer.classList.contains('hidden')) {
      lastFocusedBeforeDrawer = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    showPromptBar(false);
    hideSuggestions();
    drawer.classList.remove('hidden');
    drawer.setAttribute('aria-hidden', 'false');
    trigger?.setAttribute('aria-expanded', 'true');
    if (!isOverlayOpen('project-overlay')) {
      document.body.style.overflow = 'hidden';
    }
    requestAnimationFrame(() => {
      backdrop.classList.remove('opacity-0');
      backdrop.classList.add('opacity-100');
      panel.classList.remove('translate-x-full');
      panel.classList.add('translate-x-0');
      closeBtn?.focus();
    });
    return;
  }

  const wasOpen = !drawer.classList.contains('hidden');
  trigger?.setAttribute('aria-expanded', 'false');
  backdrop.classList.remove('opacity-100');
  backdrop.classList.add('opacity-0');
  panel.classList.remove('translate-x-0');
  panel.classList.add('translate-x-full');

  const finalizeClose = () => {
    drawer.classList.add('hidden');
    drawer.setAttribute('aria-hidden', 'true');
    if (!isOverlayOpen('project-overlay')) {
      document.body.style.overflow = '';
    }
    if (!immediate && wasOpen && lastFocusedBeforeDrawer?.isConnected) {
      lastFocusedBeforeDrawer.focus();
    }
    lastFocusedBeforeDrawer = null;
  };

  if (immediate || !wasOpen) {
    finalizeClose();
    return;
  }

  drawerCloseTimer = window.setTimeout(() => {
    drawerCloseTimer = undefined;
    finalizeClose();
  }, 160);
}

function openHelp(show: boolean): void {
  const modal = document.getElementById('tui-help-modal');
  if (!modal) return;
  if (show) {
    if (modal.classList.contains('hidden')) {
      lastFocusedBeforeHelp = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    const closeBtn = document.getElementById('tui-help-close');
    requestAnimationFrame(() => closeBtn?.focus());
  } else {
    const wasOpen = !modal.classList.contains('hidden');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    if (wasOpen && lastFocusedBeforeHelp?.isConnected) {
      lastFocusedBeforeHelp.focus();
      lastFocusedBeforeHelp = null;
    }
  }
}

function stopBoot(): void {
  bootTimers.forEach((t) => window.clearTimeout(t));
  bootTimers = [];
  const overlay = document.getElementById('tui-boot-overlay');
  overlay?.classList.add('hidden');
  overlay?.classList.remove('flex');
}

function runBoot(): void {
  stopBoot();
  const overlay = document.getElementById('tui-boot-overlay');
  const log = document.getElementById('tui-boot-log');
  if (!overlay || !log) return;

  const lines = [
    '<span class="text-penguin-blue">[tmux]</span> attaching session <span class="text-penguin-orange">igloo</span>...',
    `<span class="text-penguin-green">[theme]</span> loaded ${currentTheme()}`,
    '<span class="text-penguin-cyan">[font]</span> JetBrainsMono Nerd Font -> SauceCodePro NFM',
    '<span class="text-penguin-br-magenta">[win]</span> mapped 1:home 2:projects 3:about 4:photos',
    '<span class="text-penguin-yellow">[api]</span> /api/commits.json &amp; /api/tic-tac-toe.json online',
    '<span class="text-penguin-green">[ready]</span> press <span class="text-penguin-orange">?</span> for bindings or <span class="text-penguin-orange">:</span> for prompt',
  ];

  log.innerHTML = '';
  overlay.classList.remove('hidden');
  overlay.classList.add('flex');

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    log.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
    bootTimers.push(window.setTimeout(stopBoot, 1600));
    return;
  }

  lines.forEach((line, i) => {
    const id = window.setTimeout(() => {
      const div = document.createElement('div');
      div.innerHTML = line;
      log.appendChild(div);
    }, i * 180);
    bootTimers.push(id);
  });
  bootTimers.push(window.setTimeout(stopBoot, lines.length * 180 + 850));
}

function goToRoute(href: string): void {
  hideOutput();
  hideSuggestions();
  setMode('NORMAL');
  if (getCleanPath(href) === getCleanPath()) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  navigate(href);
}

function runCommand(rawInput: string, sigil: ':' | '/' = ':'): void {
  const input = rawInput.trim();
  const isSearch = sigil === '/' || input.startsWith('/');
  if (!input) {
    if (sigil === '/') {
      applySearchFilter('');
      hideOutput();
    }
    return;
  }

  const query = isSearch ? (input.startsWith('/') ? input.slice(1) : input) : '';
  const historyEntry = isSearch ? `/${query.trim()}` : input;

  // Record history (dedup consecutive)
  if (historyEntry !== '/' && history[history.length - 1] !== historyEntry) {
    history.push(historyEntry);
    if (history.length > MAX_HISTORY) history.shift();
    writeSession(HISTORY_KEY, history);
  }
  historyIdx = -1;
  draftInput = '';

  // Handle search prefix
  if (isSearch) {
    const count = applySearchFilter(query);
    if (!query.trim()) {
      hideOutput();
      return;
    }
    showOutput(
      `/${query}`,
      `<span class="text-penguin-cyan">${count}</span> matching item(s) highlighted. Press <span class="text-penguin-orange">:clear</span> to reset filter.`
    );
    return;
  }

  const normalized = input.startsWith(':') ? input.slice(1).trim() : input;
  const [rawCmd, ...rest] = normalized.split(/\s+/);
  const cmd = rawCmd.toLowerCase();
  const arg = rest.join(' ').trim();
  const argLower = arg.toLowerCase();

  // Numeric window jump 1-4
  if (/^[1-4]$/.test(cmd)) {
    const win = windows.find((w) => w.index === Number(cmd));
    if (win) {
      goToRoute(win.href);
      return;
    }
  }

  switch (cmd) {
    case 'help':
    case '?':
      showOutput(
        ':help',
        COMMANDS.map(
          (c) => `<span class="text-penguin-orange">${c.name.padEnd(10, ' ')}</span> <span class="text-penguin-muted">${escapeHtml(c.desc)}</span>`
        ).join('\n')
      );
      break;

    case 'ls': {
      const winLine = windows
        .map((w) => `<a href="${w.href}" class="text-penguin-blue hover:underline">${w.index}:${w.windowName}/</a>`)
        .join('  ');
      const projLine = projects
        .map((p) => `<a href="/projects?project=${encodeURIComponent(p.name)}" class="text-penguin-cyan hover:underline">${p.name}</a>`)
        .join('  ');
      showOutput(
        ':ls',
        `<span class="text-penguin-dim-text">windows/</span>\n  ${winLine}\n\n<span class="text-penguin-dim-text">projects/</span>\n  ${projLine}`
      );
      break;
    }

    case 'home':
    case '~':
      goToRoute('/');
      break;
    case 'about':
      goToRoute('/about');
      break;
    case 'projects':
      goToRoute('/projects');
      break;
    case 'photos':
      goToRoute('/photos');
      break;
    case 'notes':
      window.open('https://notes.penqguin.com', '_blank', 'noopener,noreferrer');
      showOutput(':notes', 'Opened <a href="https://notes.penqguin.com" target="_blank" rel="noopener noreferrer" class="text-penguin-cyan underline">notes.penqguin.com</a> in a new tab.');
      break;

    case 'cd':
    case 'open': {
      if (!argLower || argLower === '~' || argLower === '/') {
        goToRoute('/');
        return;
      }
      const win = windows.find((w) => w.windowName === argLower || String(w.index) === argLower);
      if (win) {
        goToRoute(win.href);
        return;
      }
      if (argLower === 'notes') {
        window.open('https://notes.penqguin.com', '_blank', 'noopener,noreferrer');
        showOutput(`:${cmd} notes`, 'Opened notes.penqguin.com');
        return;
      }
      const proj = projects.find((p) => p.name.toLowerCase() === argLower || p.title.toLowerCase() === argLower);
      if (proj) {
        goToRoute(`/projects?project=${encodeURIComponent(proj.name)}`);
        return;
      }
      showOutput(`:${cmd} ${arg}`, `<span class="text-penguin-red">not found:</span> ${escapeHtml(arg)}. Try <span class="text-penguin-orange">ls</span>.`);
      break;
    }

    case 'pwd':
      showOutput(':pwd', `<span class="text-penguin-cyan">${escapeHtml(getDisplayPath(getCleanPath()))}</span>  (${escapeHtml(getCleanPath())})`);
      break;

    case 'neofetch': {
      const surface = getSurface();
      showOutput(
        ':neofetch',
        `<span class="text-penguin-blue font-bold">michael@igloo</span>\n` +
          `<span class="text-penguin-border">─────────────────────────────</span>\n` +
          `<span class="text-penguin-orange">Role:</span>     Developer &amp; Honours Math Student\n` +
          `<span class="text-penguin-orange">School:</span>   University of Waterloo\n` +
          `<span class="text-penguin-orange">Location:</span> Toronto, ON\n` +
          `<span class="text-penguin-orange">Theme:</span>    ${currentTheme()} (${surface === 'solid' ? 'solid' : '90% blur'})\n` +
          `<span class="text-penguin-orange">Font:</span>     JetBrainsMono Nerd Font / SauceCodePro\n` +
          `<span class="text-penguin-orange">Runtime:</span>  Astro 5 + Cloudflare Workers + KV`
      );
      break;
    }

    case 'penguin':
      showOutput(
        ':penguin',
        `<span class="text-penguin-fg leading-none block text-[10px] sm:text-xs">${PENGUIN_ASCII.join('\n')}</span>`
      );
      break;

    case 'theme': {
      if (argLower === 'solid') setSurface('solid');
      else if (['glass', 'blur', 'translucent'].includes(argLower)) setSurface('glass');
      else if (themeNames.includes(argLower)) setTheme(argLower);
      const hint = argLower && argLower !== 'list' && !themeNames.includes(argLower)
        && !['solid', 'glass', 'blur', 'translucent'].includes(argLower) ? 'Unknown theme. ' : '';
      showOutput(':theme', `${hint}Active: ${currentTheme()} · ${getSurface()}\n` +
        `Colours: ${themeNames.join(' · ')}\nUse :theme nord, :theme solid or :theme glass`);
      break;
    }

    case 'github': {
      const repoList = projects
        .map(
          (p) =>
            `  <a href="${p.github}" target="_blank" rel="noopener noreferrer" class="text-penguin-blue hover:underline">${escapeHtml(p.title)}</a> <span class="text-penguin-dim-text">(${p.date})</span>`
        )
        .join('\n');
      showOutput(
        ':github',
        `<a href="https://github.com/penqguin" target="_blank" rel="noopener noreferrer" class="text-penguin-cyan underline font-semibold">github.com/penqguin</a>\n${repoList}`
      );
      break;
    }

    case 'whoami':
      showOutput(
        ':whoami',
        `<span class="text-penguin-cyan">visitor@igloo</span>: browsing Michael Maddison's portfolio terminal (mode: ${currentMode}, surface: ${getSurface()}).`
      );
      break;

    case 'sudo':
      showOutput(
        ':sudo',
        `<span class="text-penguin-red">permission denied:</span> visitor is not in the sudoers file. This portfolio is strictly read-only. Try <span class="text-penguin-orange">help</span> or <span class="text-penguin-orange">penguin</span> instead.`
      );
      break;

    case 'boot':
      hideOutput();
      runBoot();
      break;

    case 'clear':
      applySearchFilter('');
      hideOutput();
      break;

    default:
      showOutput(
        `:${cmd}`,
        `<span class="text-penguin-red">unknown command:</span> ${escapeHtml(input)}\nType <span class="text-penguin-orange">help</span> for available commands, or use <span class="text-penguin-cyan">/query</span> to filter.`
      );
  }
}

function executePrompt(value?: string): void {
  const input = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  const activeSigil = currentSigil;
  const cmd = value !== undefined ? value : input?.value || '';
  if (input) {
    input.value = '';
    input.blur();
  }
  hideSuggestions();
  setSigil(':');
  setMode('NORMAL');
  runCommand(cmd, activeSigil);
}

function loadPromptValue(input: HTMLInputElement, val: string): void {
  if (val.startsWith('/')) {
    setSigil('/');
    input.value = val.slice(1);
  } else {
    setSigil(':');
    input.value = val;
  }
  renderSuggestions(input.value);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

function isOverlayOpen(id: string): boolean {
  const el = document.getElementById(id);
  return Boolean(el && !el.classList.contains('hidden'));
}

async function updateVisitorCount(): Promise<void> {
  const dock = document.getElementById('tui-bottom-dock');
  const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-visitor-count]'));
  const el = document.getElementById('visitorCount') || targets[0];
  if (!dock || !el) return;
  if (el.dataset.loaded === 'true' || el.dataset.loaded === 'pending') {
    if (el.dataset.loaded === 'true') {
      targets.forEach((node) => {
        if (node !== el) node.textContent = el.textContent;
      });
    }
    return;
  }
  el.dataset.loaded = 'pending';
  try {
    const endpoint = dock.dataset.isDev === 'true' ? 'get' : 'hit';
    const res = await fetch(`https://abacus.jsn.cam/${endpoint}/igloo/site-visits`);
    const data = (await res.json()) as { value?: number };
    if (typeof data.value === 'number') {
      const formatted = data.value.toLocaleString();
      targets.forEach((node) => {
        node.textContent = formatted;
      });
      el.dataset.loaded = 'true';
    } else {
      delete el.dataset.loaded;
    }
  } catch {
    delete el.dataset.loaded;
    targets.forEach((node) => {
      node.textContent = '-';
    });
  }
}

function handleKeydown(e: KeyboardEvent): void {
  // Never hijack browser/OS modifier shortcuts
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const promptInput = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  const inPrompt = document.activeElement === promptInput;

  // Always allow Esc to back out of boot/help/overlay/prompt/VISUAL
  if (e.key === 'Escape') {
    if (isOverlayOpen('tui-boot-overlay')) {
      stopBoot();
      return;
    }
    if (isDrawerOpen()) {
      setDrawerOpen(false);
      return;
    }
    if (isOverlayOpen('tui-help-modal')) {
      openHelp(false);
      return;
    }
    if (isOverlayOpen('project-overlay')) {
      // ProjectOverlay handles its own Escape close; keep mode NORMAL
      setMode('NORMAL');
      return;
    }
    if (inPrompt && promptInput) {
      promptInput.blur();
      hideSuggestions();
      setSigil(':');
      setMode('NORMAL');
      return;
    }
    if (isOverlayOpen('tui-output')) {
      hideOutput();
    }
    if (activeFilter) {
      applySearchFilter('');
    }
    if (currentMode !== 'NORMAL') {
      setMode('NORMAL');
    }
    return;
  }

  // Handle prompt input controls
  if (inPrompt && promptInput) {
    if (e.key === 'Enter') {
      e.preventDefault();
      executePrompt();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const first = document.querySelector<HTMLButtonElement>('#tui-suggest [data-suggest]');
      if (first?.dataset.suggest) {
        promptInput.value = first.dataset.suggest;
        renderSuggestions(promptInput.value);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      if (historyIdx === -1) {
        draftInput = currentSigil === '/' ? `/${promptInput.value}` : promptInput.value;
        historyIdx = history.length - 1;
      } else if (historyIdx > 0) {
        historyIdx--;
      }
      loadPromptValue(promptInput, history[historyIdx] || '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx === -1) return;
      if (historyIdx < history.length - 1) {
        historyIdx++;
        loadPromptValue(promptInput, history[historyIdx] || '');
      } else {
        historyIdx = -1;
        loadPromptValue(promptInput, draftInput);
      }
    }
    return;
  }

  // Trap Tab focus inside the mobile drawer when open
  if (e.key === 'Tab' && isDrawerOpen()) {
    const panel = document.getElementById('tui-mobile-drawer-panel');
    if (panel) {
      const focusables = getFocusableElements(panel);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    return;
  }

  // Trap Tab focus inside the help modal when open
  if (e.key === 'Tab' && isOverlayOpen('tui-help-modal')) {
    const modal = document.getElementById('tui-help-modal');
    if (modal) {
      const focusables = getFocusableElements(modal);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    return;
  }

  // The native picker retains focus after selection. Preserve its other keys.
  const pickerCommand = e.key === ':' && e.target instanceof HTMLSelectElement && e.target.id === 'theme-picker';
  if (isEditableTarget(e.target) && !pickerCommand) return;

  // Don't navigate behind modal overlays
  if (isOverlayOpen('project-overlay') || isOverlayOpen('tui-boot-overlay') || isDrawerOpen()) return;

  // Global help toggle
  if (e.key === '?') {
    e.preventDefault();
    openHelp(!isOverlayOpen('tui-help-modal'));
    return;
  }

  if (isOverlayOpen('tui-help-modal')) return;

  // Mode / prompt entry
  if (e.key === ':') {
    e.preventDefault();
    focusPrompt(':');
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    focusPrompt('/');
    return;
  }
  if (e.key === 'i') {
    e.preventDefault();
    focusPrompt(':');
    return;
  }
  if (e.key === 'v') {
    e.preventDefault();
    setMode(currentMode === 'VISUAL' ? 'NORMAL' : 'VISUAL');
    return;
  }

  // Numbered windows 1-4
  if (/^[1-4]$/.test(e.key)) {
    const win = windows.find((w) => w.index === Number(e.key));
    if (win) {
      e.preventDefault();
      goToRoute(win.href);
    }
    return;
  }

  // gg / G top/bottom navigation
  if (e.key === 'g') {
    if (pendingG) {
      pendingG = false;
      window.clearTimeout(pendingGTimer);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.dispatchEvent(new CustomEvent('igloo:nav', { detail: { action: 'top' } }));
    } else {
      pendingG = true;
      window.clearTimeout(pendingGTimer);
      pendingGTimer = window.setTimeout(() => {
        pendingG = false;
      }, 450);
    }
    return;
  }
  if (e.key === 'G') {
    e.preventDefault();
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    window.dispatchEvent(new CustomEvent('igloo:nav', { detail: { action: 'bottom' } }));
    return;
  }

  // Directional navigation — let pages with grids claim the event first
  const dirMap: Record<string, 'left' | 'right' | 'up' | 'down'> = {
    h: 'left',
    ArrowLeft: 'left',
    l: 'right',
    ArrowRight: 'right',
    k: 'up',
    ArrowUp: 'up',
    j: 'down',
    ArrowDown: 'down',
  };

  if (dirMap[e.key]) {
    // Let MapLibre canvas keep native arrow-key panning when focused
    if (e.target instanceof HTMLElement && e.target.closest('.maplibregl-map, .maplibregl-canvas')) {
      if (e.key.startsWith('Arrow')) return;
    }
    const dir = dirMap[e.key];
    const evt = new CustomEvent('igloo:nav', { detail: { action: dir }, cancelable: true });
    const notHandled = window.dispatchEvent(evt);
    if (!notHandled) {
      e.preventDefault();
      return;
    }
    if (dir === 'down') {
      e.preventDefault();
      window.scrollBy({ top: 180, behavior: 'smooth' });
    } else if (dir === 'up') {
      e.preventDefault();
      window.scrollBy({ top: -180, behavior: 'smooth' });
    }
    return;
  }

  if (e.key === 'e' && !e.repeat) {
    const evt = new CustomEvent('igloo:nav', { detail: { action: 'expand' }, cancelable: true });
    if (!window.dispatchEvent(evt)) e.preventDefault();
    return;
  }

  if (e.key === 'Enter') {
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button')) return;
    const evt = new CustomEvent('igloo:nav', { detail: { action: 'enter' }, cancelable: true });
    if (!window.dispatchEvent(evt)) {
      e.preventDefault();
    }
  }
}

function initShellOnce(): void {
  if (initialized) return;
  initialized = true;

  history = readSession<string[]>(HISTORY_KEY, []);

  // Surface toggle buttons (desktop header & mobile drawer)
  setTheme(currentTheme());
  setSurface(getSurface());
  const toggleSurface = () => setSurface(getSurface() === 'solid' ? 'glass' : 'solid');
  document.getElementById('tui-surface-toggle')?.addEventListener('click', toggleSurface);
  document.getElementById('tui-drawer-surface-toggle')?.addEventListener('click', toggleSurface);

  // Mobile right-hand drawer controls
  document.getElementById('tui-drawer-open')?.addEventListener('click', () => setDrawerOpen(true));
  document.getElementById('tui-drawer-close')?.addEventListener('click', () => setDrawerOpen(false));
  document.getElementById('tui-drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));
  document.querySelectorAll<HTMLAnchorElement>('[data-drawer-link="true"]').forEach((link) => {
    link.addEventListener('click', () => setDrawerOpen(false, true));
  });
  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choice = btn.dataset.themeChoice;
      if (choice) setTheme(choice);
    });
  });

  // Tap-to-top scroll indicator & tappable active filter pill
  document.getElementById('tui-scroll-pct')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('tui-filter-pill')?.addEventListener('click', () => {
    applySearchFilter('');
    hideOutput();
  });

  // Help modal controls
  document.getElementById('tui-help-trigger')?.addEventListener('click', () => openHelp(true));
  document.getElementById('tui-help-close')?.addEventListener('click', () => openHelp(false));
  document.getElementById('tui-help-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) openHelp(false);
  });

  // Boot skip
  document.getElementById('tui-boot-skip')?.addEventListener('click', stopBoot);

  // Mode badge cycles NORMAL -> VISUAL -> INSERT
  document.getElementById('tui-mode-badge')?.addEventListener('click', () => {
    if (currentMode === 'NORMAL') setMode('VISUAL');
    else if (currentMode === 'VISUAL') focusPrompt(':');
    else setMode('NORMAL');
  });

  // Output drawer close
  document.getElementById('tui-output-close')?.addEventListener('click', hideOutput);

  // Prompt controls
  const promptInput = document.getElementById('tui-prompt-input') as HTMLInputElement | null;
  promptInput?.addEventListener('focus', () => setMode('INSERT'));
  promptInput?.addEventListener('blur', () => {
    if (currentMode === 'INSERT') setMode('NORMAL');
  });
  promptInput?.addEventListener('input', () => {
    if (promptInput.value.startsWith('/') && currentSigil !== '/') {
      setSigil('/');
      promptInput.value = promptInput.value.slice(1);
    }
    renderSuggestions(promptInput.value);
  });

  document.getElementById('tui-prompt-run')?.addEventListener('click', () => executePrompt());

  document.getElementById('tui-prompt-toggle')?.addEventListener('click', () => {
    const bar = document.getElementById('tui-prompt-bar');
    const isHidden = bar?.classList.contains('hidden');
    if (isHidden) {
      focusPrompt(':');
    } else {
      showPromptBar(false);
      setMode('NORMAL');
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-quick-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.quickCmd;
      if (!cmd) return;
      if (cmd === '/') {
        focusPrompt('/');
        return;
      }
      runCommand(cmd);
    });
  });

  // Save scroll position and close transient drawers/modals before navigating between Astro routes
  document.addEventListener('astro:before-preparation', () => {
    const positions = readSession<Record<string, number>>(SCROLL_KEY, {});
    positions[getCleanPath()] = window.scrollY;
    writeSession(SCROLL_KEY, positions);
    setDrawerOpen(false, true);
    showPromptBar(false);
    hideOutput();
    hideSuggestions();
    openHelp(false);
    stopBoot();
  });

  // Restore state on each page load
  document.addEventListener('astro:page-load', () => {
    updateActiveWindow();
    setTheme(currentTheme());
    setSurface(getSurface());
    updateScrollPct();
    updateVisitorCount();

    const positions = readSession<Record<string, number>>(SCROLL_KEY, {});
    const savedY = positions[getCleanPath()];
    if (typeof savedY === 'number' && savedY > 0 && !window.location.search.includes('project=')) {
      requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: 'auto' }));
    }

    if (activeFilter) {
      applySearchFilter(activeFilter);
    }
  });

  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('scroll', updateScrollPct, { passive: true });
  window.addEventListener('resize', () => {
    updateScrollPct();
    if (window.innerWidth >= 640 && isDrawerOpen()) {
      setDrawerOpen(false, true);
    }
  }, { passive: true });
}

initShellOnce();
updateActiveWindow();
updateScrollPct();
updateVisitorCount();
