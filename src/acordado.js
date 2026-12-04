// Impede o Windows de voltar a dormir enquanto o programa roda (inclusive na espera da saída).
// Quando o programa termina, o Windows volta às regras normais de suspensão.
import { spawn, spawnSync } from 'node:child_process';

const MANTER = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace PontoWeb -Name Energia -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(int f);'
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED (0x80000001): o sistema fica acordado; a tela pode desligar.
if (-not [PontoWeb.Energia]::SetThreadExecutionState(-2147483647)) { exit 1 }
Wait-Process -Id $env:PONTO_PID -ErrorAction SilentlyContinue`;

let filho = null;

export function manterAcordado() {
  filho = spawn('powershell.exe', ['-NoProfile', '-Command', MANTER], {
    env: { ...process.env, PONTO_PID: String(process.pid), PSModulePath: undefined },
    stdio: 'ignore',
    windowsHide: true,
  });
  filho.on('error', () => {});
  filho.unref();
  process.once('exit', () => filho?.kill());
}

// Devolve { despertar, ultimaEntrada } (Date) ou null: quando o Windows acordou pela última vez
// e quando houve a última tecla ou movimento do mouse nesta sessão.
const CONSULTAR = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace PontoWeb -Name Entrada -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Info { public uint cbSize; public uint dwTime; }
[DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info i);
[DllImport("kernel32.dll")] static extern uint GetTickCount();
public static uint Ocioso() { var i = new Info(); i.cbSize = 8; if (!GetLastInputInfo(ref i)) return 0; return unchecked(GetTickCount() - i.dwTime); }
'@
$ocioso = [PontoWeb.Entrada]::Ocioso()
$ev = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Power-Troubleshooter'; Id = 1 } -MaxEvents 1
[Console]::Out.Write((@{ ocioso = $ocioso; despertar = $ev.TimeCreated.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress))`;

function consultar() {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', CONSULTAR], {
    env: { ...process.env, PSModulePath: undefined }, encoding: 'utf8', windowsHide: true,
  });
  if (r.status !== 0) return null;
  const { ocioso, despertar } = JSON.parse(r.stdout);
  return { despertar: new Date(despertar), ultimaEntrada: new Date(Date.now() - ocioso) };
}

const hora = (d) => d.toLocaleTimeString('pt-BR');

function suspender() {
  filho?.kill();
  // Último argumento false: mantém os timers de despertar para o próximo horário.
  spawnSync('powershell.exe', ['-NoProfile', '-Command',
    "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"],
  { windowsHide: true, timeout: 30000 });
}

// Suspende o computador se foi a tarefa que o acordou (o Windows acordou até 15 minutos antes de `inicio`).
// Antes, espera o teclado e o mouse ficarem `semUsoMs` parados, por até `esperaMaxMs`: um sinal isolado
// (mouse sensível, o próprio despertar) não impede, mas alguém usando o computador sim.
export async function suspenderSeAcordouSozinho(inicio, log, {
  semUsoMs = 5 * 60000, esperaMaxMs = 15 * 60000, intervaloMs = 15000, consultarEstado = consultar, suspenderAgora = suspender,
} = {}) {
  const fim = Date.now() + esperaMaxMs;
  let avisou = false;
  for (;;) {
    const estado = consultarEstado();
    if (!estado) return log('Não suspendi: não consegui ler o estado de energia do Windows.');
    const { despertar, ultimaEntrada } = estado;
    if (despertar < inicio - 15 * 60000) {
      return log(`Não suspendi: o computador já estava ligado antes da tarefa (acordou às ${hora(despertar)}).`);
    }
    const ocioso = Date.now() - ultimaEntrada;
    if (ocioso >= semUsoMs) {
      log(`Suspendendo o computador (acordou às ${hora(despertar)}; último uso do teclado ou mouse às ${hora(ultimaEntrada)}).`);
      return suspenderAgora();
    }
    if (Date.now() + intervaloMs > fim) {
      return log(`Não suspendi: o computador está em uso (último uso do teclado ou mouse às ${hora(ultimaEntrada)}).`);
    }
    if (!avisou) {
      avisou = true;
      log(`Aguardando ${semUsoMs / 60000} min sem uso do teclado e do mouse para suspender (até ${hora(new Date(fim))}).`);
    }
    await new Promise((r) => setTimeout(r, intervaloMs));
  }
}
