import { Repository } from './git';

export interface BlameLine { line: number; hash: string; author: string; date: string; summary: string }

export function parseBlame(raw: string): BlameLine[] {
  const result: BlameLine[] = [];
  let current: BlameLine | undefined;
  for (const row of raw.split('\n')) {
    const header = /^([a-f0-9]{40}|[a-f0-9]{64}) \d+ (\d+)(?: \d+)?$/.exec(row);
    if (header) current = { line: Number(header[2]) - 1, hash: header[1], author: '', date: '', summary: '' };
    else if (current) {
      if (row.startsWith('author ')) current.author = row.slice(7);
      else if (row.startsWith('author-time ')) {
        const time = Number(row.slice(12)) * 1000;
        if (Number.isFinite(time)) current.date = new Date(time).toISOString().slice(0, 10);
      } else if (row.startsWith('summary ')) current.summary = row.slice(8);
      else if (row.startsWith('\t')) {
        if (/^0+$/.test(current.hash)) { current.author = '未提交'; current.date = ''; current.summary = '本地未提交的修改'; }
        result.push(current); current = undefined;
      }
    }
  }
  return result;
}

export async function blame(repo: Repository, file: string, ref: string, contents?: string): Promise<BlameLine[]> {
  if (!file || file.startsWith('/') || file.split(/[\\/]/).includes('..') || file.includes('\0')) throw new Error('无效的文件路径。');
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(ref)) throw new Error('无效的提交。');
  const args = ['--literal-pathspecs', 'blame', '--line-porcelain', '--encoding=UTF-8'];
  if (contents === undefined) args.push(ref);
  else args.push('--contents', '-');
  return parseBlame(await repo.run([...args, '--', file], undefined, { input: contents }));
}
