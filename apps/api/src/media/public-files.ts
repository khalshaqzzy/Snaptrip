import { chmod, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isOld, list, writeWhole } from './files.js';

const safe = (part: string): string => {
  if (!/^[\w-]{1,120}$/.test(part)) throw new Error('Not a name for a file');
  return part;
};

/** Files that anyone can open under `/uploads`: photos of curated and of published trips. */
export class PublicFiles {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async writeStory(slug: string, photoId: string, bytes: Uint8Array): Promise<void> {
    await this.write(join(this.root, 'stories', safe(slug), `${safe(photoId)}.webp`), bytes);
  }

  async removeStory(slug: string): Promise<void> {
    await rm(join(this.root, 'stories', safe(slug)), { recursive: true, force: true });
  }

  async removeSeed(slug: string): Promise<void> {
    await rm(join(this.root, 'seed', safe(slug)), { recursive: true, force: true });
  }

  /** Answers whether it was not there yet. `path` is `<slug>/<file>.webp`. */
  async writeSeed(path: string, bytes: Uint8Array): Promise<boolean> {
    const [slug = '', file = ''] = path.split('/');
    const target = join(this.root, 'seed', safe(slug), `${safe(file.replace(/\.webp$/, ''))}.webp`);
    const there = await readFile(target).catch(() => null);
    if (there?.equals(bytes)) return false;
    await this.write(target, bytes);
    return true;
  }

  /** Deletes photos of stories that are not public, such as when the disk did not answer before. */
  async sweep(isPublic: (slugs: string[]) => Promise<Set<string>>): Promise<void> {
    const root = join(this.root, 'stories');
    const slugs = await list(root);
    if (!slugs.length) return;
    const open = await isPublic(slugs);
    for (const slug of slugs) {
      // A young one can belong to a story that is about to be published.
      if (open.has(slug) || !(await isOld(join(root, slug)))) continue;
      await rm(join(root, slug), { recursive: true, force: true });
    }
  }

  /** The proxy reads these as another user, whatever the umask of this process is. */
  private async write(path: string, bytes: Uint8Array): Promise<void> {
    await writeWhole(path, bytes, 0o644, 0o755);
    await chmod(path, 0o644);
    for (let at = dirname(path); at.startsWith(this.root); at = dirname(at)) {
      if (((await stat(at)).mode & 0o055) !== 0o055) await chmod(at, 0o755);
      if (at === this.root) break;
    }
  }
}
