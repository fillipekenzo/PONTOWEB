// Controla o Chrome por pipe (DevTools Protocol): sem dependências e sem porta de rede aberta.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const CAMINHOS = [
  process.env.CHROME_PATH,
  `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)']}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
];

export async function abrirChrome({ perfil, visivel, carregarImagens }) {
  const exe = CAMINHOS.find((c) => c && existsSync(c));
  if (!exe) throw new Error('Chrome/Edge não encontrado. Defina a variável CHROME_PATH.');

  const args = [
    '--remote-debugging-pipe', `--user-data-dir=${perfil}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-component-update', '--disable-default-apps', '--mute-audio',
    '--renderer-process-limit=1', '--disk-cache-size=20971520',
    '--window-size=1280,800',
    // Com o PC em uso, a janela abre atrás das outras; sem isto o Chrome pausa a página "oculta"
    // e o login trava depois de clicar em Entrar.
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-features=Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion',
  ];
  if (!visivel) args.push('--headless', '--disable-gpu');
  if (!carregarImagens) args.push('--blink-settings=imagesEnabled=false');
  args.push('about:blank');

  const proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , entrada, saida] = proc.stdio;
  const pendentes = new Map();
  const ouvintes = new Map();
  let ultimoId = 0;
  let encerrado = null;

  const encerrar = (motivo) => {
    encerrado ??= new Error(motivo);
    for (const p of pendentes.values()) p.reject(encerrado);
    pendentes.clear();
  };
  const fim = new Promise((r) => proc.once('close', r));
  proc.once('exit', () => encerrar('O navegador foi fechado.'));
  proc.once('error', (e) => encerrar(`Não foi possível abrir o navegador: ${e.message}`));
  entrada.on('error', () => encerrar('O navegador foi fechado.'));
  saida.on('error', () => {});

  let resto = Buffer.alloc(0);
  saida.on('data', (dados) => {
    resto = resto.length ? Buffer.concat([resto, dados]) : dados;
    for (let i; (i = resto.indexOf(0)) >= 0; resto = resto.subarray(i + 1)) {
      const msg = JSON.parse(resto.subarray(0, i).toString('utf8'));
      if (msg.method) ouvintes.get(msg.method)?.(msg.params);
      const p = pendentes.get(msg.id);
      if (!p) continue;
      pendentes.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    }
  });

  const enviar = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (encerrado) return reject(encerrado);
      const id = ++ultimoId;
      pendentes.set(id, { resolve, reject });
      entrada.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });

  const fechar = async () => {
    if (!encerrado) await enviar('Browser.close').catch(() => {});
    const t = setTimeout(() => proc.kill(), 5000);
    await fim;
    clearTimeout(t);
  };

  try {
    let alvo;
    for (let i = 0; i < 50 && !alvo; i++) {
      const { targetInfos } = await enviar('Target.getTargets');
      alvo = targetInfos.find((t) => t.type === 'page');
      if (!alvo) await new Promise((r) => setTimeout(r, 100));
    }
    if (!alvo) throw new Error('O navegador abriu sem nenhuma aba.');
    const { sessionId } = await enviar('Target.attachToTarget', { targetId: alvo.targetId, flatten: true });
    // A página se comporta como se tivesse o foco, mesmo atrás das janelas de quem está usando o PC.
    await enviar('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
    return { enviar, pagina: (m, p) => enviar(m, p, sessionId), aoEvento: (m, f) => ouvintes.set(m, f), fechar };
  } catch (e) {
    await fechar();
    throw e;
  }
}
