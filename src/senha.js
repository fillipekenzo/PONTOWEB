// Guarda a senha cifrada pelo Windows (DPAPI): só este usuário, neste computador, consegue ler.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const SALVAR = `
$ErrorActionPreference = 'Stop'
$s = Read-Host 'Senha' -AsSecureString
if ($s.Length -eq 0) { exit 1 }
ConvertFrom-SecureString $s | Set-Content -LiteralPath $env:PONTO_ARQUIVO -Encoding ascii`;

const LER = `
$ErrorActionPreference = 'Stop'
$s = (Get-Content -LiteralPath $env:PONTO_ARQUIVO).Trim() | ConvertTo-SecureString
$t = (New-Object Net.NetworkCredential('', $s)).Password
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t))`;

function powershell(script, arquivo, stdio) {
  return spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
    env: { ...process.env, PONTO_ARQUIVO: arquivo, PSModulePath: undefined },
    encoding: 'utf8',
    stdio,
  });
}

export function salvarSenha(arquivo) {
  if (powershell(SALVAR, arquivo, 'inherit').status !== 0) throw new Error('Senha não foi salva.');
}

export function lerSenha(arquivo) {
  if (process.env.PONTO_SENHA) return process.env.PONTO_SENHA;
  if (!existsSync(arquivo)) throw new Error('Senha não cadastrada. Rode: npm run senha');
  const r = powershell(LER, arquivo, ['ignore', 'pipe', 'inherit']);
  if (r.status !== 0) throw new Error('Não foi possível ler a senha. Rode: npm run senha');
  return Buffer.from(r.stdout.trim(), 'base64').toString('utf8');
}
