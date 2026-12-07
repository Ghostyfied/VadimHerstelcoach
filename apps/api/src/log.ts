export type LogEntry = Readonly<Record<string, string | number>>;

export type Log = (entry: LogEntry) => void;

export const writeLog: Log = (entry) => {
  process.stdout.write(`${JSON.stringify(entry)}\n`);
};
