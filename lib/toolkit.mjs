// Tools a specialist can be given: skills and MCP servers from the official plugin catalog already on this
// PC, loaded per run (never installed globally). Every tool costs tokens on every iteration, so roles get
// a small default kit and the lead adds others per task (`atelier add ... --tools a,b`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renameRetry } from './home.mjs';

// Google Chrome, when installed: headless Chrome can use the GPU, unlike Playwright's bundled headless shell.
export function chromePath() {
  const dirs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  return dirs.map(d => path.join(d, 'Google/Chrome/Application/chrome.exe')).find(f => fs.existsSync(f)) || '';
}

// How agents' own scripts should start a browser so WebGL draws on the GPU (told to them in their prompt).
export const GPU_LAUNCH = "chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })";

const CATALOG_DIR =path.join(os.homedir(), '.claude', 'plugins', 'marketplaces', 'claude-plugins-official');

export const TOOLS = {
  'frontend-design': {
    what: 'Skill: distinctive, production-grade UI design and front-end code (avoids generic AI-looking layouts)',
    plugin: 'plugins/frontend-design',
  },
  playwright: {
    what: 'MCP: a headless browser to open pages, click through flows and take screenshots for checking UI work',
    // Pinned, and always headless and isolated: nothing appears on the owner's screen. With Chrome installed it
    // draws on the graphics card (lib/playwright-gpu.json); Playwright's own headless shell draws WebGL on the CPU.
    mcp: { command: 'npx', args: ['-y', '@playwright/mcp@0.0.83', '--headless', '--isolated', ...(chromePath() ? ['--config', fileURLToPath(new URL('./playwright-gpu.json', import.meta.url))] : [])] },
  },
  context7: {
    what: "MCP: current documentation and examples for libraries and frameworks (saves guessing at APIs). Queries go to context7.com. Needs a free API key in CONTEXT7_API_KEY",
    needs: 'CONTEXT7_API_KEY',
    mcp: { type: 'http', url: 'https://mcp.context7.com/mcp', headers: { CONTEXT7_API_KEY: '${CONTEXT7_API_KEY}' } },
  },
  'security-guidance': {
    what: 'Hook: warns while editing when code follows insecure patterns (injection, unsafe deserialisation and the like)',
    plugin: 'plugins/security-guidance',
  },
  'code-simplifier': {
    what: 'Agent: simplifies and tidies recently changed code without changing behaviour',
    plugin: 'plugins/code-simplifier',
  },
  // Atelier's own kits live in this repo (kits/), so they ship with Atelier instead of coming from the catalog.
  threejs: {
    what: 'Skill: three.js scenes, WebGPU/TSL, performance budgets, proving visuals with screenshots and frame times, 3D HTML presentations',
    kit: 'kits/threejs',
  },
  // A chosen few of addyosmani/agent-skills, adapted for agents nobody is watching (lib/agent-skills/SOURCE.md). One
  // plugin folder each, so a role loads only its own.
  ...Object.fromEntries(Object.entries({
    'debugging-and-error-recovery': 'finding the root cause of a failing test, broken build or bug',
    'test-driven-development': 'writing the failing test first, then the code',
    'api-and-interface-design': 'designing endpoints, contracts and module boundaries that are hard to misuse',
    'security-and-hardening': 'untrusted input, sign-in, secrets, personal data and dependencies',
    'code-review-and-quality': 'what else to look for when reviewing a change',
    'accessibility-engineering': 'auditing and fixing screens for keyboard, contrast and screen reader access',
    'performance-optimization': 'measuring before and after, then fixing what is actually slow',
  }).map(([n, what]) => [n, { what: `Skill: ${what}`, kit: `lib/agent-skills/${n}` }])),
  // Loads nothing itself: naming it makes claudeArgs (lib/runner.mjs) leave out --strict-mcp-config.
  connectors: {
    what: "The owner's claude.ai connectors (e.g. Figma, Mobbin), which agents don't load unless a task names this",
  },
};

// Default kits per role. Kept small on purpose: add a tool to a task when it needs one.
const DEBUG = 'debugging-and-error-recovery', TDD = 'test-driven-development', SECURITY = 'security-and-hardening';

export const ROLE_KITS = {
  designer: ['frontend-design', 'threejs', 'accessibility-engineering'],
  frontend: ['frontend-design', 'context7', 'threejs', DEBUG, 'accessibility-engineering', 'performance-optimization'],
  gameplay: ['context7', 'threejs', DEBUG, 'performance-optimization'],
  backend: ['context7', 'security-guidance', DEBUG, TDD, 'api-and-interface-design', SECURITY],
  systems: ['context7', 'security-guidance', DEBUG, TDD, SECURITY],
  builder: ['context7', DEBUG, TDD],
  // Tools whose 'needs' (an API key) isn't set are skipped at run time, so kits work before sign-up.
  reviewer: ['security-guidance', SECURITY, 'code-review-and-quality'],
  'game-designer': [],
  auditor: [],
  voice: ['context7', 'security-guidance', DEBUG, TDD],
  cognition: ['context7', 'security-guidance', DEBUG, TDD],
  persona: [],
  ml: ['context7', DEBUG],
  researcher: ['context7'],
};

export function kitFor(role, extra = '') {
  const names = [...(ROLE_KITS[role || 'builder'] || []), ...String(extra || '').split(/[\s,]+/)].map(s => s.trim()).filter(Boolean);
  return [...new Set(names)].filter(n => TOOLS[n] && (!TOOLS[n].needs || process.env[TOOLS[n].needs]));
}

export function unknown(list) {
  return String(list || '').split(/[\s,]+/).filter(Boolean).filter(n => !TOOLS[n]);
}

// claude CLI arguments that load a kit. MCP servers go in a per-run config file in the run folder.
export function args(names, runDir) {
  const out = [];
  const mcp = {};
  for (const n of names) {
    const t = TOOLS[n];
    if (t.plugin) {
      const dir = path.join(CATALOG_DIR, t.plugin);
      if (fs.existsSync(dir)) out.push('--plugin-dir', dir);
    }
    if (t.kit) {
      const dir = fileURLToPath(new URL(`../${t.kit}`, import.meta.url));
      if (fs.existsSync(dir)) out.push('--plugin-dir', dir);
    }
    if (t.mcp) mcp[n] = t.mcp;
  }
  if (Object.keys(mcp).length && runDir) {
    const file = path.join(runDir, 'mcp.json');
    // With the agent account on, the agent can write the run folder, so whatever sits at mcp.json may be a link it
    // planted to a file of the owner's: never write through it (request q6s9). A new file nobody could have made
    // in advance (wx), renamed over the name, replaces the link itself.
    const tmp = `${file}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ mcpServers: mcp }, null, 2), { flag: 'wx' });
    renameRetry(tmp, file);
    // `--mcp-config` takes several values; the = form keeps it from swallowing the next argument.
    out.push(`--mcp-config=${file}`);
  }
  return out;
}

export function describe() {
  return Object.entries(TOOLS).map(([n, t]) => `${n.padEnd(30)} ${t.what}${t.needs && !process.env[t.needs] ? ` [inactive: ${t.needs} not set]` : ''}`).join('\n') +
    '\n\nSynced skills (pdf, docx, xlsx, design critique and more) are available to every specialist.' +
    '\n\nDefault kits: ' + Object.entries(ROLE_KITS).map(([r, k]) => `${r}: ${k.join(', ') || 'none'}`).join(' · ');
}
