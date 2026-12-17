import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..', '..');
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const projectNotes = readFileSync(join(root, 'CLAUDE.project.md'), 'utf8');

/** The text of the `## ` section `heading` of `text`, up to the next `## ` heading. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}\n`);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

describe('the documents that name the video tools', () => {
  it('the README says how to install ffmpeg and names the three video settings', () => {
    expect(section(readme, 'Install the tools')).toContain('sudo apt install ffmpeg');
    for (const name of ['VIDEO_DIR', 'FFMPEG_PATH', 'FFPROBE_PATH']) {
      expect(section(readme, "The server's settings"), name).toContain(`\`${name}\``);
    }
  });

  it('CLAUDE.project.md lists ffmpeg and ffprobe as required tooling', () => {
    const tooling = section(projectNotes, 'Required tooling');

    expect(tooling).toContain('ffmpeg');
    expect(tooling).toContain('ffprobe');
  });
});
