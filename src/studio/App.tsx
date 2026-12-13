import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Bookmark,
  Check,
  ChevronDown,
  CircleAlert,
  FolderOpen,
  Gamepad2,
  LibraryBig,
  LoaderCircle,
  Moon,
  Music2,
  Scissors,
  Sun,
  X,
  FilePlus2,
  Download,
  Upload,
  PencilLine,
} from 'lucide-react';
import { disposePlayer, slug } from './bridge';
import { Studio, type Draft, type Page, type Work, useStudio, errorText, sendText, withFile } from './context';
import { backup, BACKUP_LIMIT, createGame, restore, saveAsset, type Game } from './library/model';
import { listGames, openGame, persist, startup, type GameRef } from './library/store';
import { exampleGame, exampleId } from './library/examples';
import { Music } from './views/Music';
import { Effects } from './views/Effects';
import { Editor } from './views/Editor';
import { Library } from './views/Library';
import { Playtest } from './views/Playtest';

const pages = [
  { id: 'music', title: 'Music', Icon: Music2 },
  { id: 'effect', title: 'Sound FX', Icon: AudioLines },
  { id: 'editor', title: 'Editor', Icon: Scissors },
  { id: 'playtest', title: 'Playtest', Icon: Gamepad2 },
  { id: 'library', title: 'Library', Icon: LibraryBig },
] as const;

function ProjectDialog({ close: unmount }: { close: () => void }) {
  const { game, projects, run, commit, changeGame, dirty } = useStudio();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [rename, setRename] = useState(game.name);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const close = () => {
    dialog.current?.close();
    unmount();
  };
  const leave = () =>
    !dirty.size ||
    window.confirm('Switch project and discard unsaved drafts? Saved assets will stay in the library.');
  const switchTo = (get: () => Promise<Game>) => {
    if (!leave()) return;
    close();
    run('Opening project', async () => changeGame(await get()));
  };
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="project-title"
    >
      <div className="row">
        <h2 className="grow" id="project-title">
          Game projects
        </h2>
        <button aria-label="Close projects" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      <p>
        Saved in this browser on this device. Back up saved assets before moving computers or clearing site data.
      </p>
      <button
        onClick={() =>
          switchTo(async () => {
            const existing = projects.find((g) => g.id === exampleId);
            return existing ? openGame(existing.id) : persist(exampleGame());
          })
        }
      >
        <Bookmark />
        Open example project · 13 cues and 26 effects
      </button>
      <div className="project-list">
        {projects.map((p) => (
          <button className="row plain" key={p.id} onClick={() => switchTo(() => openGame(p.id))}>
            <FolderOpen />
            <span className="grow">{p.name}</span>
            <small>{p.id.slice(0, 6)}</small>
            {game.id === p.id && <Check />}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          switchTo(() => persist(createGame(name)));
        }}
      >
        <input
          className="grow"
          aria-label="New project name"
          placeholder="New game name"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary" disabled={!name.trim()}>
          <FilePlus2 />
          Create project
        </button>
      </form>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          close();
          run('Renaming', () => commit({ ...game, name: rename.trim() }, 'Project renamed'));
        }}
      >
        <input
          className="grow"
          aria-label="Current project name"
          maxLength={80}
          value={rename}
          onChange={(e) => setRename(e.target.value)}
        />
        <button disabled={!rename.trim() || rename.trim() === game.name}>
          <PencilLine />
          Rename
        </button>
      </form>
      <div className="row wrap">
        <button
          onClick={() => {
            close();
            run('Building backup', async () => sendText(slug(game.name) + '.atlas.json', await backup(game)));
          }}
        >
          <Download />
          Back up project
        </button>
        <label className="button file">
          <Upload />
          Restore a copy
          <input
            type="file"
            accept=".json"
            aria-label="Restore project backup"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                switchTo(async () => {
                  if (file.size > BACKUP_LIMIT) throw new Error('Backup exceeds 128 MiB.');
                  const copy = await restore(await file.text());
                  return persist({ ...copy, name: copy.name.slice(0, 73) + ' (copy)' });
                });
            }}
          />
        </label>
      </div>
      <small>Restore checks file integrity. Review the origins and rights of external backups before use.</small>
    </dialog>
  );
}

export default function App() {
  const [game, setGame] = useState<Game>();
  const [projects, setProjects] = useState<GameRef[]>([]);
  const [page, setPage] = useState<Page>('music');
  // Opening even the same game accepts a new snapshot and discards confirmed drafts.
  // Ordinary saves must leave every other open draft and its dirty flag intact.
  const [workspaceKey, setWorkspaceKey] = useState(0);
  const [dirty, setDirty] = useState(new Set<Page>());
  const [drafts, setDrafts] = useState<Partial<Record<Page, { key: number; draft: Draft }>>>({});
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('atlas-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [picker, setPicker] = useState(false);
  const [notice, setNotice] = useState({ text: '', error: false });
  const [work, setWork] = useState('');
  const job = useRef<AbortController | null>(null);
  const serial = useRef(0);
  const message = useCallback((text: string, error = false) => setNotice({ text, error }), []);
  const changed = useCallback(
    (p: Page, value: boolean) =>
      setDirty((old) => {
        if (old.has(p) === value) return old;
        const next = new Set(old);
        if (value) next.add(p);
        else next.delete(p);
        return next;
      }),
    []
  );
  useEffect(() => {
    if (!notice.text || notice.error) return;
    const hide = () => message('');
    const timer = setTimeout(hide, 4200);
    const dismiss = (e: FocusEvent) => {
      if (!(e.target as HTMLElement)?.closest('.notice')) hide();
    };
    document.addEventListener('focusin', dismiss);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusin', dismiss);
    };
  }, [notice, message]);
  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLElement>('header,.workspace')) el.inert = !!work;
  }, [work]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.size || job.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('atlas-theme', dark ? 'dark' : 'light');
    } catch {
      /* Theme preference is optional. */
    }
  }, [dark]);
  useEffect(() => {
    let live = true;
    startup()
      .then(async (g) => {
        const names = await listGames();
        if (live) {
          setGame(g);
          setProjects(names);
        }
      })
      .catch(async (e) => {
        const names = await listGames().catch(() => []);
        if (live) {
          setProjects(names);
          message('Local library could not open. ' + errorText(e), true);
        }
      });
    return () => {
      live = false;
      job.current?.abort();
      disposePlayer();
    };
  }, [message]);
  const run = useCallback(
    (label: string, action: Work) => {
      if (job.current) return;
      const controller = new AbortController();
      job.current = controller;
      setWork(label);
      message('');
      const perform = async () => {
        try {
          await action(setWork, controller.signal);
        } catch (e) {
          if (controller.signal.aborted) message('Cancelled.');
          else message(errorText(e), true);
        } finally {
          job.current = null;
          setWork('');
        }
      };
      void perform();
    },
    [message]
  );
  if (!game)
    return (
      <div className="startup">
        {notice.text ? (
          <main className="panel stack recovery">
            <h1>Open a local project</h1>
            <p role="alert">{notice.text}</p>
            <p>
              Check browser site storage and available space. Keep existing data intact. You can try another
              project or open a new one to restore a backup.
            </p>
            <div className="row wrap">
              <button onClick={() => location.reload()}>Retry</button>
              <button
                onClick={() =>
                  run('Creating project', async () => changeGame(await persist(createGame('New collection'))))
                }
              >
                Start a new project
              </button>
            </div>
            {projects.length > 0 && (
              <div className="project-list">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    className="plain"
                    onClick={() => run('Opening project', async () => changeGame(await openGame(p.id)))}
                  >
                    <FolderOpen />
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </main>
        ) : (
          <>
            <LoaderCircle className="spin" />
            {work || 'Opening Motif Atlas…'}
          </>
        )}
      </div>
    );
  function remember(next: Game) {
    setGame(next);
    setProjects((old) => [
      { id: next.id, name: next.name, generation: next.generation },
      ...old.filter((p) => p.id !== next.id),
    ]);
  }
  function changeGame(next: Game) {
    setDrafts({});
    setDirty(new Set());
    remember(next);
    setPage(next.id === exampleId ? 'library' : 'music');
    message('Opened ' + next.name);
    setWorkspaceKey((previous) => previous + 1);
  }
  const go = (p: Page, draft?: Draft) => {
    if (
      draft &&
      dirty.has(p) &&
      !window.confirm('Replace the unsaved draft in ' + pages.find((v) => v.id === p)?.title + '?')
    )
      return;
    if (draft) setDrafts((old) => ({ ...old, [p]: { key: ++serial.current, draft } }));
    message('');
    setPage(p);
    window.scrollTo(0, 0);
  };
  const commit = async (next: Game, notice: string) => {
    remember(await persist(next));
    message(notice);
  };
  const save = async (draft: Draft, asNew = false) => {
    const next = saveAsset(withFile(game, draft), draft.name, draft.rev, asNew ? undefined : draft.id);
    await commit(next, 'Saved ' + next.assets[0]!.name + ' · version ' + next.assets[0]!.versions.length);
    return next.assets[0]!.id;
  };
  return (
    <Studio.Provider value={{ game, projects, go, commit, save, run, message, changeGame, changed, dirty }}>
      <header>
        <div className="topbar">
          <div className="brand">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <rect width="36" height="36" rx="11" fill="currentColor" />
              <path
                d="M7 22v-7m5 12V10m6 11V7m6 19V12m5 9v-5"
                stroke="white"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </svg>
            Motif Atlas
          </div>
          <nav aria-label="Studio">
            {pages.map(({ id, title, Icon }) => (
              <button
                key={id}
                aria-label={title}
                aria-current={page === id ? 'page' : undefined}
                className="plain"
                onClick={() => go(id)}
              >
                <Icon />
                {title}
                {id === 'library' && game.assets.length > 0 && <small>{game.assets.length}</small>}
                {dirty.has(id) && <i title="Unsaved draft" />}
              </button>
            ))}
          </nav>
          <div className="row tools">
            <button
              className="plain project"
              aria-label={'Game projects · ' + game.name}
              onClick={() => setPicker(true)}
            >
              <FolderOpen />
              <span>{game.name}</span>
              <ChevronDown />
            </button>
            <button
              className="icon plain"
              aria-label={dark ? 'Light theme' : 'Dark theme'}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </div>
      </header>
      <div className="workspace" key={workspaceKey}>
        <div hidden={page !== 'music'}>
          <Music key={drafts.music?.key ?? 0} active={page === 'music'} initial={drafts.music?.draft} />
        </div>
        <div hidden={page !== 'effect'}>
          <Effects key={drafts.effect?.key ?? 0} active={page === 'effect'} initial={drafts.effect?.draft} />
        </div>
        <div hidden={page !== 'editor'}>
          <Editor key={drafts.editor?.key ?? 0} active={page === 'editor'} initial={drafts.editor?.draft} />
        </div>
        {page === 'library' && <Library />}
        {page === 'playtest' && <Playtest initial={drafts.playtest?.draft} />}
      </div>
      {notice.text && (
        <div className={'notice ' + (notice.error ? 'error' : '')} role={notice.error ? 'alert' : 'status'}>
          {notice.error ? <CircleAlert /> : <Check />}
          <span>{notice.text}</span>
          <button className="plain icon" aria-label="Dismiss" onClick={() => message('')}>
            <X />
          </button>
        </div>
      )}
      {picker && <ProjectDialog close={() => setPicker(false)} />}
      {work && (
        <div className="progress" role="alert" aria-busy="true">
          <LoaderCircle className="spin" />
          {work}
          {work.includes(' / ') && <button onClick={() => job.current?.abort()}>Cancel</button>}
        </div>
      )}
    </Studio.Provider>
  );
}
