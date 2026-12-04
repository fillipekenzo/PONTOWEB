// Usa o Agendador de Tarefas do Windows: nada fica rodando entre um horário e outro.
import { spawnSync } from 'node:child_process';
import { DIAS, antecedencia, paraHora, paraMinutos } from './horario.js';

const DIAS_WINDOWS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Sem StartWhenAvailable: se o computador estiver desligado, o horário é perdido, não atrasado.
// WakeToRun: acorda o computador suspenso ou hibernado no horário.
export const MONTAR = `
$ErrorActionPreference = 'Stop'
$dias = $env:PONTO_DIAS -split ','
$gatilhos = @($env:PONTO_HORARIOS -split ',' | ForEach-Object { New-ScheduledTaskTrigger -Weekly -DaysOfWeek $dias -At ([datetime]$_) })
$acao = New-ScheduledTaskAction -Execute $env:PONTO_NODE -Argument 'src\\index.js' -WorkingDirectory $env:PONTO_RAIZ
$opcoes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Hours 3)
`;

export function ambiente(config, raiz) {
  return {
    ...process.env,
    PSModulePath: undefined,
    PONTO_RAIZ: raiz,
    PONTO_NODE: process.execPath,
    PONTO_DIAS: config.diasDaSemana.map((d) => DIAS_WINDOWS[DIAS.indexOf(d)]).join(','),
    // Inicia antes de cada horário, para poder bater mais cedo; o programa espera o minuto sorteado.
    PONTO_HORARIOS: config.horarios.map((h, i) => paraHora(paraMinutos(h) - antecedencia(config, i))).join(','),
  };
}

function powershell(script, env) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) throw new Error('O Agendador de Tarefas recusou a operação.');
}

export function agendar(config, raiz) {
  powershell(`${MONTAR}
Register-ScheduledTask -TaskName 'PONTOWEB' -Action $acao -Trigger $gatilhos -Settings $opcoes -Force`, ambiente(config, raiz));
}

export function desagendar(config, raiz) {
  powershell(`$ErrorActionPreference = 'Stop'
Unregister-ScheduledTask -TaskName 'PONTOWEB' -Confirm:$false`, ambiente(config, raiz));
}
