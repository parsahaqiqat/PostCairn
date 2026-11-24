type LogValue = string | number | boolean | null;
type LogLevel = 'info' | 'warn' | 'error';

export function log(level: LogLevel, event: string, fields: Record<string, LogValue> = {}) {
  if (level === 'info' && process.env.POSTCAIRN_LOG_LEVEL === 'warn') return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, service: process.env.POSTCAIRN_PROCESS || 'api', event, ...fields });
  if (level === 'info') console.log(line);
  else console.error(line);
}
