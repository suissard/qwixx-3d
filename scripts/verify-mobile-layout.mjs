import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const CHROME_BIN =
  process.env.CHROME_BIN ||
  '/home/admini/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = Number(process.env.VERIFY_PORT || 4181);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const CAPTURES_DIR = process.env.CAPTURES_DIR || '';

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timeout en attente de ${url}`);
}

async function createCdpSession(port) {
  await waitForHttp(`http://127.0.0.1:${port}/json/version`);
  const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await listRes.json();
  const page = targets.find((t) => t.type === 'page') || targets[0];
  if (!page?.webSocketDebuggerUrl) {
    throw new Error('Aucune cible page Chromium trouvée');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  return { send, close: () => ws.close() };
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
  }
  return res.result?.value;
}

async function waitForSelector(cdp, selector, timeoutMs = 12000) {
  await evalJs(
    cdp,
    `new Promise((resolve, reject) => {
      const deadline = Date.now() + ${timeoutMs};
      const tick = () => {
        if (document.querySelector(${JSON.stringify(selector)})) return resolve(true);
        if (Date.now() > deadline) return reject(new Error('Timeout selector: ' + ${JSON.stringify(selector)}));
        setTimeout(tick, 80);
      };
      tick();
    })`,
  );
}

async function saveShot(cdp, outPath) {
  if (!outPath) return;
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, Buffer.from(shot.data, 'base64'));
}

async function measureViewport(cdp, width, height, capturePrefix) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await cdp.send('Page.navigate', { url: BASE_URL });
  await waitForSelector(cdp, '#tab-mode-wifi');
  await new Promise((r) => setTimeout(r, 250));

  // 1. Accueil par défaut (En ligne)
  const setupDefault = await evalJs(
    cdp,
    `(() => {
      const tabs = Array.from(document.querySelectorAll('#setup-mode-tabs button[id^="tab-mode-"]'));
      const panel = document.querySelector('#setup-mode-panel');
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
        defaultPanelMounted: Boolean(document.querySelector('#setup-wifi-panel')),
        modePanelScrollHeight: panel ? panel.scrollHeight : null,
        modePanelClientHeight: panel ? panel.clientHeight : null,
        tabs: tabs.map((el) => ({
          id: el.id,
          label: el.querySelectorAll('span')[1]?.textContent?.trim() || el.textContent.trim(),
          ariaPressed: el.getAttribute('aria-pressed'),
          width: Math.round(el.getBoundingClientRect().width),
          y: Math.round(el.getBoundingClientRect().top),
        })),
      };
    })()`,
  );

  if (capturePrefix) {
    await saveShot(cdp, `${capturePrefix}-apres-accueil-${width}.png`);
  }

  // 2. Vérifie tous les onglets (LAN, Local 2j, Local 5j, Saisie) sans défilement de page
  const otherTabs = {};
  for (const [name, selector, extraClick] of [
    ['LAN', '#tab-mode-offline', null],
    ['Local_2j', '#tab-mode-local', null],
    ['Local_5j', '#tab-mode-local', 'button[data-count="5"]'],
    ['Saisie_2j', '#tab-mode-manual', 'button[data-count="2"]'],
  ]) {
    await evalJs(
      cdp,
      `(() => {
        document.querySelector(${JSON.stringify(selector)})?.click();
      })()`,
    );
    await new Promise((r) => setTimeout(r, 120));
    if (extraClick) {
      await evalJs(
        cdp,
        `(() => {
          document.querySelector(${JSON.stringify(extraClick)})?.click();
        })()`,
      );
      await new Promise((r) => setTimeout(r, 120));
    }
    otherTabs[name] = await evalJs(
      cdp,
      `(() => ({
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
      }))()`,
    );
  }

  // 3. Démarre une partie (mode Saisie) et vérifie l'absence du journal par défaut
  await evalJs(cdp, `document.querySelector('#btn-start-manual')?.click()`);
  await waitForSelector(cdp, '#game-screen');
  await new Promise((r) => setTimeout(r, 200));

  const gameBeforeJournal = await evalJs(
    cdp,
    `(() => ({
      innerHeight: window.innerHeight,
      docScrollHeight: document.documentElement.scrollHeight,
      noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
      journalAbsentFromDom:
        document.querySelector('#game-journal-page') === null &&
        document.querySelector('#game-journal-section') === null &&
        document.querySelector('#game-journal-list') === null,
      historyButtonLabel: document.querySelector('#btn-open-journal')?.textContent?.replace(/\\s+/g, ' ').trim() || null,
    }))()`,
  );

  // 4. Joue 8 tours rapides en mode Saisie pour remplir le journal d'événements réels (> 24 entrées)
  for (let turn = 0; turn < 8; turn++) {
    await evalJs(
      cdp,
      `(() => {
        const picks = document.querySelectorAll('.manual-die-pick-btn');
        if (picks.length >= 36) {
          picks[2].click();  // white1 = 3
          picks[9].click();  // white2 = 4
          picks[13].click(); // red = 2
          picks[22].click(); // yellow = 5
          picks[24].click(); // green = 1
          picks[35].click(); // blue = 6
        }
      })()`,
    );
    await new Promise((r) => setTimeout(r, 40));
    await evalJs(cdp, `document.querySelector('#dock-btn-submit-manual-dice')?.click()`);
    await new Promise((r) => setTimeout(r, 40));
    // P1 joueur 1 -> passe, P1 joueur 2 -> passe, P2 actif -> passe (génère lancés + pénalité/passages au journal)
    await evalJs(cdp, `document.querySelector('#dock-btn-confirm-p1')?.click()`);
    await new Promise((r) => setTimeout(r, 40));
    await evalJs(cdp, `document.querySelector('#dock-btn-confirm-p1')?.click()`);
    await new Promise((r) => setTimeout(r, 40));
    await evalJs(cdp, `document.querySelector('#dock-btn-confirm-p2')?.click()`);
    await new Promise((r) => setTimeout(r, 40));
    // Si fin de partie (4 pénalités), on ferme la modale victoire pour pouvoir ouvrir l'Historique
    const isGameOver = await evalJs(
      cdp,
      `Boolean(document.querySelector('#victory-modal'))`,
    );
    if (isGameOver) {
      // Ne quitte pas, on veut encore plus d'entrées ? 8 tours ou 4 pénalités (7 tours = 15+ entrées)
      // On vérifie si la modale bloque l'accès : on peut tester l'historique avant 4 pénalités !
      break;
    }
  }

  // Si on a atteint GAME_OVER, recommence une partie avec coches (pour éviter les 4 pénalités et avoir 25+ entrées)
  const endedEarly = await evalJs(cdp, `Boolean(document.querySelector('#victory-modal'))`);
  if (endedEarly) {
    await cdp.send('Page.navigate', { url: BASE_URL });
    await waitForSelector(cdp, '#tab-mode-manual');
    await evalJs(cdp, `document.querySelector('#tab-mode-manual')?.click()`);
    await new Promise((r) => setTimeout(r, 80));
    await evalJs(cdp, `document.querySelector('button[data-count="5"]')?.click()`);
    await new Promise((r) => setTimeout(r, 80));
    await evalJs(cdp, `document.querySelector('#btn-start-manual')?.click()`);
    await waitForSelector(cdp, '#game-screen');
    await new Promise((r) => setTimeout(r, 150));

    // 5 joueurs, 12 tours : chacun coche une case en P1 ou P2 -> ~25-35 entrées de journal sans éliminer personne
    const whiteValues = [
      [0, 6],   // 1+1 = 2 (idx 0 red/yellow)
      [1, 6],   // 2+1 = 3 (idx 1)
      [1, 7],   // 2+2 = 4 (idx 2)
      [2, 7],   // 3+2 = 5 (idx 3)
      [2, 8],   // 3+3 = 6 (idx 4)
      [3, 8],   // 4+3 = 7 (idx 5)
      [3, 9],   // 4+4 = 8 (idx 6)
      [4, 9],   // 5+4 = 9 (idx 7)
      [4, 10],  // 5+5 = 10 (idx 8)
    ];
    for (let t = 0; t < whiteValues.length; t++) {
      const [w1, w2] = whiteValues[t];
      await evalJs(
        cdp,
        `(() => {
          const picks = document.querySelectorAll('.manual-die-pick-btn');
          if (picks.length >= 36) {
            picks[${w1}].click();
            picks[${w2}].click();
            picks[12].click();
            picks[18].click();
            picks[24].click();
            picks[30].click();
          }
        })()`,
      );
      await new Promise((r) => setTimeout(r, 35));
      await evalJs(cdp, `document.querySelector('#dock-btn-submit-manual-dice')?.click()`);
      await new Promise((r) => setTimeout(r, 35));
      for (let p = 0; p < 5; p++) {
        await evalJs(
          cdp,
          `(() => {
            const cell = document.querySelector('[data-cell="red:${t}"]');
            if (cell && !cell.disabled) cell.click();
          })()`,
        );
        await new Promise((r) => setTimeout(r, 25));
        await evalJs(cdp, `document.querySelector('#dock-btn-confirm-p1')?.click()`);
        await new Promise((r) => setTimeout(r, 25));
      }
      await evalJs(cdp, `document.querySelector('#dock-btn-confirm-p2')?.click()`);
      await new Promise((r) => setTimeout(r, 35));
    }
  }

  // 5. Ouvre la page Historique
  await evalJs(cdp, `document.querySelector('#btn-open-journal')?.click()`);
  await waitForSelector(cdp, '#game-journal-list');
  await new Promise((r) => setTimeout(r, 250));

  const journalOpen = await evalJs(
    cdp,
    `(() => {
      const list = document.querySelector('#game-journal-list');
      const style = list ? getComputedStyle(list) : null;
      const ancestorsOverflowHidden = [];
      let el = list?.parentElement || null;
      while (el && el !== document.documentElement) {
        if (getComputedStyle(el).overflowY === 'hidden' || getComputedStyle(el).overflow === 'hidden') {
          ancestorsOverflowHidden.push(el.id || el.tagName);
        }
        el = el.parentElement;
      }
      return {
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
        entryCount: Number(document.querySelector('#game-journal-count')?.textContent || '0'),
        listScrollHeight: list ? list.scrollHeight : null,
        listClientHeight: list ? list.clientHeight : null,
        listScrollsInternally: list ? list.scrollHeight > list.clientHeight : false,
        listOverflowY: style ? style.overflowY : null,
        ancestorsOverflowHidden,
        gameScreenAbsent: document.querySelector('#game-screen') === null,
      };
    })()`,
  );

  if (capturePrefix) {
    // Laisse les toasts/confettis transitoires du dernier coup se dissiper avant la capture
    await new Promise((r) => setTimeout(r, 2600));
    await saveShot(cdp, `${capturePrefix}-historique-${width}.png`);
  }

  // 6. Referme la page Historique et vérifie le retour en jeu
  await evalJs(cdp, `document.querySelector('#btn-close-journal')?.click()`);
  await waitForSelector(cdp, '#game-screen');
  await new Promise((r) => setTimeout(r, 150));

  const journalClosed = await evalJs(
    cdp,
    `(() => ({
      backToGameScreen: Boolean(document.querySelector('#game-screen')),
      journalAbsentAgain: document.querySelector('#game-journal-list') === null,
    }))()`,
  );

  return {
    setupDefault,
    otherTabs,
    gameBeforeJournal,
    journalOpen,
    journalClosed,
  };
}

async function measurePalmares(cdp, width, height, capturesDir) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: true,
  });

  // 1. État vide
  await cdp.send('Page.navigate', { url: BASE_URL });
  await waitForSelector(cdp, '#btn-open-palmares-setup');
  await evalJs(cdp, `window.localStorage.removeItem('qwixx.history.v1')`);
  await cdp.send('Page.reload', {});
  await waitForSelector(cdp, '#btn-open-palmares-setup');
  await new Promise((r) => setTimeout(r, 150));

  await evalJs(cdp, `document.querySelector('#btn-open-palmares-setup')?.click()`);
  await waitForSelector(cdp, '#palmares-page');
  await new Promise((r) => setTimeout(r, 200));

  const emptyState = await evalJs(
    cdp,
    `(() => {
      const content = document.querySelector('#palmares-content');
      const style = content ? getComputedStyle(content) : null;
      const ancestorsOverflowHidden = [];
      let el = content?.parentElement || null;
      while (el && el !== document.documentElement) {
        if (getComputedStyle(el).overflowY === 'hidden' || getComputedStyle(el).overflow === 'hidden') {
          ancestorsOverflowHidden.push(el.id || el.tagName);
        }
        el = el.parentElement;
      }
      return {
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
        emptyVisible: Boolean(document.querySelector('#palmares-empty')),
        contentOverflowY: style ? style.overflowY : null,
        ancestorsOverflowHidden,
      };
    })()`,
  );

  if (capturesDir && width === 390) {
    await saveShot(cdp, `${capturesDir}/palmares-vide-390.png`);
  }

  // 2. État rempli (3 parties simulées : aujourd'hui, hier, il y a 5 jours dont une égalité)
  const now = Date.now();
  const dayMs = 86_400_000;
  const sampleStore = {
    version: 1,
    games: [
      {
        id: 'demo-1',
        endedAt: now - 30 * 60 * 1000,
        mode: 'WIFI',
        players: [
          { name: 'Maman', emoji: '🦊', score: 74, rank: 1 },
          { name: 'Papa', emoji: '🐼', score: 58, rank: 2 },
          { name: 'Léo', emoji: '🦁', score: 49, rank: 3 },
        ],
        winnerName: 'Maman',
        rounds: 13,
      },
      {
        id: 'demo-2',
        endedAt: now - dayMs,
        mode: 'LOCAL',
        players: [
          { name: 'Maman', emoji: '🦊', score: 66, rank: 1 },
          { name: 'Léo', emoji: '🦁', score: 61, rank: 2 },
          { name: 'Emma', emoji: '🦄', score: 44, rank: 3 },
        ],
        winnerName: 'Maman',
        rounds: 11,
      },
      {
        id: 'demo-3',
        endedAt: now - 5 * dayMs,
        mode: 'MANUAL',
        players: [
          { name: 'Papa', emoji: '🐼', score: 62, rank: 1 },
          { name: 'Léo', emoji: '🦁', score: 62, rank: 1 },
        ],
        winnerName: null,
        rounds: 10,
      },
    ],
  };

  await evalJs(
    cdp,
    `window.localStorage.setItem('qwixx.history.v1', ${JSON.stringify(JSON.stringify(sampleStore))})`,
  );
  await cdp.send('Page.reload', {});
  await waitForSelector(cdp, '#btn-open-palmares-setup');
  await new Promise((r) => setTimeout(r, 150));

  await evalJs(cdp, `document.querySelector('#btn-open-palmares-setup')?.click()`);
  await waitForSelector(cdp, '#palmares-standings');
  await new Promise((r) => setTimeout(r, 250));

  const populatedState = await evalJs(
    cdp,
    `(() => {
      const content = document.querySelector('#palmares-content');
      const style = content ? getComputedStyle(content) : null;
      const ancestorsOverflowHidden = [];
      let el = content?.parentElement || null;
      while (el && el !== document.documentElement) {
        if (getComputedStyle(el).overflowY === 'hidden' || getComputedStyle(el).overflow === 'hidden') {
          ancestorsOverflowHidden.push(el.id || el.tagName);
        }
        el = el.parentElement;
      }
      return {
        innerHeight: window.innerHeight,
        docScrollHeight: document.documentElement.scrollHeight,
        noPageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
        standingsRows: document.querySelectorAll('#palmares-standings tbody tr').length,
        recentGames: document.querySelectorAll('#palmares-recent-games article').length,
        contentScrollHeight: content ? content.scrollHeight : null,
        contentClientHeight: content ? content.clientHeight : null,
        contentOverflowY: style ? style.overflowY : null,
        ancestorsOverflowHidden,
      };
    })()`,
  );

  if (capturesDir && width === 390) {
    await saveShot(cdp, `${capturesDir}/palmares-rempli-390.png`);
  }

  // Nettoie pour ne pas polluer la suite
  await evalJs(cdp, `window.localStorage.removeItem('qwixx.history.v1')`);

  return { emptyState, populatedState };
}

async function runSelfTestCheck(cdp) {
  await cdp.send('Page.navigate', { url: `${BASE_URL}?selftest=1` });
  await evalJs(
    cdp,
    `new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const tick = () => {
        const el = document.querySelector('#selftest-summary');
        if (el && (el.textContent.includes('réussis') || el.textContent.includes('échec'))) {
          return resolve(true);
        }
        if (Date.now() > deadline) return reject(new Error('Timeout selftest'));
        setTimeout(tick, 100);
      };
      tick();
    })`,
  );
  return evalJs(cdp, `document.querySelector('#selftest-summary')?.textContent?.trim() || ''`);
}

const debugPort = 9220 + Math.floor(Math.random() * 600);
const vite = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'ignore',
});

let chrome;
try {
  await waitForHttp(BASE_URL);
  chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${debugPort}`,
      '--window-size=390,844',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const cdp = await createCdpSession(debugPort);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const prefix = CAPTURES_DIR ? `${CAPTURES_DIR}/menu-en-ligne` : '';
  const m390 = await measureViewport(cdp, 390, 844, prefix);
  const m360 = await measureViewport(cdp, 360, 640, '');
  const palmares390 = await measurePalmares(cdp, 390, 844, CAPTURES_DIR);
  const palmares360 = await measurePalmares(cdp, 360, 640, '');
  const selftest = await runSelfTestCheck(cdp);

  const report = {
    '390x844': m390,
    '360x640': m360,
    palmares390,
    palmares360,
    selftest,
  };

  console.log(JSON.stringify(report, null, 2));

  // Assertions strictes
  const assertions = [
    ['390x844 accueil sans scroll', m390.setupDefault.noPageScroll],
    ['360x640 accueil sans scroll', m360.setupDefault.noPageScroll],
    ['390x844 LAN sans scroll', m390.otherTabs.LAN.noPageScroll],
    ['360x640 LAN sans scroll', m360.otherTabs.LAN.noPageScroll],
    ['390x844 Local 5j sans scroll', m390.otherTabs.Local_5j.noPageScroll],
    ['360x640 Local 5j sans scroll', m360.otherTabs.Local_5j.noPageScroll],
    ['390x844 Saisie sans scroll', m390.otherTabs.Saisie_2j.noPageScroll],
    ['360x640 Saisie sans scroll', m360.otherTabs.Saisie_2j.noPageScroll],
    ['390x844 jeu sans scroll', m390.gameBeforeJournal.noPageScroll],
    ['360x640 jeu sans scroll', m360.gameBeforeJournal.noPageScroll],
    ['390x844 journal absent avant ouverture', m390.gameBeforeJournal.journalAbsentFromDom],
    ['360x640 journal absent avant ouverture', m360.gameBeforeJournal.journalAbsentFromDom],
    ['390x844 journal scrollHeight > clientHeight', m390.journalOpen.listScrollsInternally],
    ['360x640 journal scrollHeight > clientHeight', m360.journalOpen.listScrollsInternally],
    ['390x844 journal overflow-y auto/scroll', ['auto', 'scroll'].includes(m390.journalOpen.listOverflowY)],
    ['360x640 journal overflow-y auto/scroll', ['auto', 'scroll'].includes(m360.journalOpen.listOverflowY)],
    ['390x844 journal sans ancêtre overflow-hidden', m390.journalOpen.ancestorsOverflowHidden.length === 0],
    ['360x640 journal sans ancêtre overflow-hidden', m360.journalOpen.ancestorsOverflowHidden.length === 0],
    ['390x844 retour au jeu', m390.journalClosed.backToGameScreen && m390.journalClosed.journalAbsentAgain],
    ['360x640 retour au jeu', m360.journalClosed.backToGameScreen && m360.journalClosed.journalAbsentAgain],
    ['390x844 Palmarès vide sans scroll', palmares390.emptyState.noPageScroll && palmares390.emptyState.emptyVisible],
    ['360x640 Palmarès vide sans scroll', palmares360.emptyState.noPageScroll && palmares360.emptyState.emptyVisible],
    ['390x844 Palmarès rempli sans scroll', palmares390.populatedState.noPageScroll && palmares390.populatedState.standingsRows === 4 && palmares390.populatedState.recentGames === 3],
    ['360x640 Palmarès rempli sans scroll', palmares360.populatedState.noPageScroll && palmares360.populatedState.standingsRows === 4 && palmares360.populatedState.recentGames === 3],
    ['390x844 Palmarès overflow-y auto/scroll', ['auto', 'scroll'].includes(palmares390.populatedState.contentOverflowY) && palmares390.populatedState.ancestorsOverflowHidden.length === 0],
    ['360x640 Palmarès overflow-y auto/scroll', ['auto', 'scroll'].includes(palmares360.populatedState.contentOverflowY) && palmares360.populatedState.ancestorsOverflowHidden.length === 0],
    ['?selftest=1 24/24 vert', selftest.includes('24 / 24 tests réussis')],
  ];

  const failures = assertions.filter(([, ok]) => !ok);
  if (failures.length > 0) {
    console.error('ÉCHECS DE VÉRIFICATION :', failures.map(([k]) => k));
    process.exitCode = 1;
  }

  cdp.close();
} finally {
  if (chrome) chrome.kill('SIGKILL');
  vite.kill('SIGKILL');
}
