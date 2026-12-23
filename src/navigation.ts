// Navigation types and data
export interface NavLink {
  index?: number;
  logo?: string;
  text: string;
  windowName?: string;
  href: string;
}

export interface ContentLink extends NavLink {
  logo: string;
  text: string;
  href: string;
}

export interface logo {
  logo: boolean;
}

export interface HeaderData {
  links: NavLink[];
}

export interface FooterData {
  contentLinks: ContentLink[];
}

export const windows: NavLink[] = [
  { index: 1, logo: 'mdi:home', text: 'Home', windowName: 'home', href: '/' },
  { index: 2, text: 'Projects', windowName: 'projects', href: '/projects' },
  { index: 3, text: 'About', windowName: 'about', href: '/about' },
  { index: 4, text: 'Photos', windowName: 'photos', href: '/photos' },
];

export const externalLinks: NavLink[] = [
  { text: 'Notes', windowName: 'notes', href: 'https://notes.penqguin.com' },
];

export const headerData: HeaderData = {
  links: [...windows, ...externalLinks],
};

export const footerData: FooterData = {
  contentLinks: [
    {
      logo: 'mdi:github',
      text: 'GitHub',
      href: 'https://github.com/penqguin',
    },
    {
      logo: 'mdi:linkedin',
      text: 'LinkedIn',
      href: 'https://www.linkedin.com/in/michaelpanmaddison/',
    },
  ],
};

export interface Project {
  name: string;
  title: string;
  description: string;
  image: string;
  artwork: string;
  artworkAnim: string;
  date: string;
  featured: boolean;
  github: string;
  tags: string[];
  readme?: string;
}

// Project artwork WebPs are generated deterministically by scripts/generate-project-artwork.py.
// Original thumbnails in /project-thumbnails/*.jpg are retained for optional original view.
export const projects: Project[] = [
  {
    name: 'igloo',
    title: 'Igloo',
    description:
      'A modern Astro-based static site generator portfolio with TypeScript, Tailwind CSS, and responsive design.',
    image: '/project-thumbnails/igloo.jpg',
    artwork: '/project-artwork/igloo.webp?v=44ba8b91',
    artworkAnim: '/project-artwork/igloo-anim.webp?v=b6bdd23f',
    date: '2025',
    featured: true,
    github: 'https://github.com/Penqguin/igloo',
    tags: ['astro', 'typescript', 'tailwind', 'web'],
    readme: 'https://raw.githubusercontent.com/Penqguin/igloo/main/README.md',
  },
  {
    name: 'PengWM',
    title: 'PengWM',
    description: 'A lightweight window manager built with performance and simplicity in mind.',
    image: '/project-thumbnails/PengWM.jpg',
    artwork: '/project-artwork/PengWM.webp?v=1fcd7fb8',
    artworkAnim: '/project-artwork/PengWM-anim.webp?v=e325d314',
    date: '2025',
    featured: true,
    github: 'https://github.com/Penqguin/PengWM',
    tags: ['window-manager', 'systems', 'Rust'],
    readme: 'https://raw.githubusercontent.com/Penqguin/PengWM/master/README.md',
  },
  {
    name: 'Penguins',
    title: 'Penguins',
    description: 'A Rust terminal client for T3 Code chat on macOS with a Codex-style interface.',
    image: '/project-thumbnails/Penguins.svg',
    artwork: '/project-artwork/Penguins.webp?v=b8cea90c',
    artworkAnim: '/project-artwork/Penguins-anim.webp?v=0a5bd930',
    date: '2026',
    featured: false,
    github: 'https://github.com/Penqguin/Penguins',
    tags: ['Rust', 'TUI', 'macOS', 'T3 Code'],
    readme: 'https://raw.githubusercontent.com/Penqguin/Penguins/main/README.md',
  },
  {
    name: 'ONotes',
    title: 'ONotes',
    description: 'My personal notes for classes and projects.',
    image: '/project-thumbnails/ONotes.jpg',
    artwork: '/project-artwork/ONotes.webp?v=ff9a47e9',
    artworkAnim: '/project-artwork/ONotes-anim.webp?v=db205f5c',
    date: '2025',
    featured: false,
    github: 'https://github.com/Penqguin/ONotes',
    tags: ['algorithms', 'data-structures', 'notes', 'Quartz v4'],
    readme: 'https://raw.githubusercontent.com/Penqguin/ONotes/main/README.md',
  },
  {
    name: 'Iceberg',
    title: 'Iceberg',
    description: 'Github stats fetcher.',
    image: '/project-thumbnails/Iceberg.jpg',
    artwork: '/project-artwork/Iceberg.webp?v=f6e27970',
    artworkAnim: '/project-artwork/Iceberg-anim.webp?v=3f75ff24',
    date: '2026',
    featured: false,
    github: 'https://github.com/Penqguin/Iceberg',
    tags: ['rust', 'github', 'stats', 'api'],
    readme: 'https://raw.githubusercontent.com/Penqguin/Iceberg/main/README.md',
  },
];

export const PENGUIN_ASCII = [
  '      ▄▄▄▄▄▄████████████▄▄▄▄▄▄      ',
  '   ▄████████████████████████████▄   ',
  ' ▄████████████████████████████████▄ ',
  '████████████████████████████████████',
  '████████▀▀▀▀▀██████████▀▀▀▀▀████████',
  '██████▀       ▀██████▀       ▀██████',
  '█████▌   ███            ███   ▐█████',
  '█████▌   ███   ▄████▄   ███   ▐█████',
  '██████▄        ▀████▀        ▄██████',
  '████████▄▄▄▄▄▄        ▄▄▄▄▄▄████████',
  ' ██████████████████████████████████ ',
  '  ▀██████████████████████████████▀  ',
  '     ▀▀██████████████████████▀▀     ',
];
