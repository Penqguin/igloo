// Penguin uses the original Ghostty tokens defined in global.css.
const palettes = {
  nord: '2e3440 242933 434c5e 596780 eceff4 d8dee9 a9b8ce f28b96 a3be8c ebcb8b 81a1c1 b48ead 8fbcbb d08770 88c0d0',
  dracula: '282a36 1e1f29 343746 56596e f8f8f2 d5d6e0 a5aacb ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd ffb86c 99eaff',
  mocha: '1e1e2e 11111b 313244 585b70 cdd6f4 bac2de 9399b2 f38ba8 a6e3a1 f9e2af 89b4fa cba6f7 94e2d5 fab387 89dceb',
  gruvbox: '282828 1d2021 3c3836 665c54 ebdbb2 d5c4a1 bdae93 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c fe8019 b8d9a0',
  rosepine: '191724 13111c 26233a 524f67 e0def4 c4a7e7 a19cb7 eb6f92 9ccfd8 f6c177 9ccfd8 c4a7e7 ebbabc f6c177 b4e3eb',
  forest: '202d2a 15211e 30413a 50685c e1ead9 c3d4bf 9db4a5 f28b82 a7d28d e5c98f 8ac6b0 d6abc7 83dbbc f1a675 a6ead4',
  amber: '21190f 160f08 332514 654623 ffe5b4 e5c496 c5a171 ff8965 e8cc75 ffdb82 ffb84d f59660 ffd789 ff9747 ffe6a6',
  midnight: '090b12 030408 141826 30394e e6eeff b9c7e3 909fbd ff718f 67e8a5 f9d679 62aaff b297ff 4ee4e9 ffab72 91faff',
};
export const themeNames = ['penguin', ...Object.keys(palettes)];
const roles = 'bg bg-dark panel border fg muted dim-text red green yellow blue magenta cyan orange br-cyan'.split(' ');
export const themeCss = Object.entries(palettes).map(([name, palette]) => {
  const tokens = palette.split(' ').map((hex, i) => `--color-penguin-${roles[i]}:#${hex};`);
  return `html[data-theme="${name}"]{${tokens.join('')}
    --color-penguin-black:var(--color-penguin-bg-dark);
    --color-penguin-br-magenta:var(--color-penguin-magenta);
    --color-penguin-dim:var(--color-penguin-dim-text);
    --color-penguin-selection-bg:var(--color-penguin-cyan);
  }`;
}).join('\n');
