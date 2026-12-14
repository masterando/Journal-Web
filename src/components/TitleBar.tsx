import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Minus, Square, X } from 'lucide-react';

interface TitleBarProps {
  onOpenSettings: () => void;
}

type MenuCategoryKey = 'FILE' | 'EDIT' | 'VIEW' | 'WINDOW';

interface SubMenuItem {
  type: 'item';
  label: string;
  shortcut?: string;
  onSelect: () => void;
}

interface SubMenuDivider {
  type: 'divider';
}

type SubMenuEntry = SubMenuItem | SubMenuDivider;

interface ElectronWindowApi {
  electronAPI?: {
    sendCommand?: (cmd: string) => void;
  };
}

function sendElectronCommand(cmd: string): boolean {
  const api = (window as unknown as ElectronWindowApi).electronAPI;
  if (typeof api?.sendCommand === 'function') {
    api.sendCommand(cmd);
    return true;
  }
  return false;
}

export function TitleBar({ onOpenSettings }: TitleBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<MenuCategoryKey | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const closeSubmenuTimerRef = useRef<number | null>(null);
  const webZoomRef = useRef<number>(1);

  const closeAllMenus = () => {
    if (closeSubmenuTimerRef.current) {
      window.clearTimeout(closeSubmenuTimerRef.current);
      closeSubmenuTimerRef.current = null;
    }
    setMenuOpen(false);
    setActiveCategory(null);
  };

  useEffect(() => {
    if (!menuOpen) {
      setActiveCategory(null);
      return;
    }

    const handleMouseDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        closeAllMenus();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeAllMenus();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (closeSubmenuTimerRef.current) {
        window.clearTimeout(closeSubmenuTimerRef.current);
      }
    };
  }, []);

  const cancelCloseTimer = () => {
    if (closeSubmenuTimerRef.current) {
      window.clearTimeout(closeSubmenuTimerRef.current);
      closeSubmenuTimerRef.current = null;
    }
  };

  const openCategory = (key: MenuCategoryKey) => {
    cancelCloseTimer();
    setActiveCategory(key);
  };

  const scheduleClearCategory = () => {
    cancelCloseTimer();
    closeSubmenuTimerRef.current = window.setTimeout(() => {
      setActiveCategory(null);
    }, 120);
  };

  const runEditAction = async (
    cmd: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'delete' | 'selectAll'
  ) => {
    closeAllMenus();
    const active = document.activeElement;
    const isInput =
      active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;

    if (cmd === 'copy') {
      const ok = document.execCommand('copy');
      if (!ok) {
        const selectedText = window.getSelection()?.toString() ?? '';
        if (selectedText && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(selectedText).catch(() => {});
        }
      }
      return;
    }

    if (cmd === 'cut') {
      const ok = document.execCommand('cut');
      if (!ok && isInput) {
        const start = active.selectionStart ?? 0;
        const end = active.selectionEnd ?? 0;
        if (end > start) {
          const text = active.value.slice(start, end);
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text).catch(() => {});
          }
          active.setRangeText('', start, end, 'start');
          active.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      return;
    }

    if (cmd === 'paste') {
      const ok = document.execCommand('paste');
      if (!ok && navigator.clipboard?.readText && isInput) {
        try {
          const text = await navigator.clipboard.readText();
          const start = active.selectionStart ?? active.value.length;
          const end = active.selectionEnd ?? active.value.length;
          active.setRangeText(text, start, end, 'end');
          active.dispatchEvent(new Event('input', { bubbles: true }));
        } catch {
          // Clipboard permission may be unavailable in restricted contexts
        }
      }
      return;
    }

    if (cmd === 'delete') {
      const ok = document.execCommand('delete');
      if (!ok && isInput) {
        const start = active.selectionStart ?? 0;
        const end = active.selectionEnd ?? 0;
        if (end > start) {
          active.setRangeText('', start, end, 'start');
          active.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      return;
    }

    if (cmd === 'selectAll') {
      if (isInput) {
        active.select();
      } else {
        document.execCommand('selectAll');
      }
      return;
    }

    document.execCommand(cmd);
  };

  const applyWebZoom = (mode: 'actual' | 'in' | 'out') => {
    if (mode === 'actual') webZoomRef.current = 1;
    else if (mode === 'in') webZoomRef.current = Math.min(1.5, Number((webZoomRef.current + 0.1).toFixed(2)));
    else webZoomRef.current = Math.max(0.7, Number((webZoomRef.current - 0.1).toFixed(2)));

    const docEl = document.documentElement as HTMLElement & { style: CSSStyleDeclaration & { zoom?: string } };
    docEl.style.zoom = webZoomRef.current === 1 ? '' : String(webZoomRef.current);
  };

  const handleReload = (force: boolean) => {
    closeAllMenus();
    const sent = sendElectronCommand(force ? 'force-reload' : 'reload');
    if (!sent) {
      window.location.reload();
    }
  };

  const handleZoom = (cmd: 'actual-size' | 'zoom-in' | 'zoom-out') => {
    closeAllMenus();
    const sent = sendElectronCommand(cmd);
    if (!sent) {
      if (cmd === 'actual-size') applyWebZoom('actual');
      else if (cmd === 'zoom-in') applyWebZoom('in');
      else applyWebZoom('out');
    }
  };

  const handleToggleFullscreen = () => {
    closeAllMenus();
    const sent = sendElectronCommand('toggle-fullscreen');
    if (!sent) {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      } else {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
    }
  };

  const categories: { key: MenuCategoryKey; label: string; items: SubMenuEntry[] }[] = [
    {
      key: 'FILE',
      label: 'File',
      items: [
        {
          type: 'item',
          label: 'Settings',
          shortcut: 'Ctrl+Comma',
          onSelect: () => {
            closeAllMenus();
            onOpenSettings();
          },
        },
        {
          type: 'item',
          label: 'Exit',
          shortcut: 'Ctrl+Q',
          onSelect: () => {
            closeAllMenus();
            sendElectronCommand('quit');
          },
        },
      ],
    },
    {
      key: 'EDIT',
      label: 'Edit',
      items: [
        {
          type: 'item',
          label: 'Undo',
          shortcut: 'Ctrl+Z',
          onSelect: () => void runEditAction('undo'),
        },
        {
          type: 'item',
          label: 'Redo',
          shortcut: 'Ctrl+Y',
          onSelect: () => void runEditAction('redo'),
        },
        { type: 'divider' },
        {
          type: 'item',
          label: 'Cut',
          shortcut: 'Ctrl+X',
          onSelect: () => void runEditAction('cut'),
        },
        {
          type: 'item',
          label: 'Copy',
          shortcut: 'Ctrl+C',
          onSelect: () => void runEditAction('copy'),
        },
        {
          type: 'item',
          label: 'Paste',
          shortcut: 'Ctrl+V',
          onSelect: () => void runEditAction('paste'),
        },
        {
          type: 'item',
          label: 'Delete',
          shortcut: 'Del',
          onSelect: () => void runEditAction('delete'),
        },
        { type: 'divider' },
        {
          type: 'item',
          label: 'Select All',
          shortcut: 'Ctrl+A',
          onSelect: () => void runEditAction('selectAll'),
        },
      ],
    },
    {
      key: 'VIEW',
      label: 'View',
      items: [
        {
          type: 'item',
          label: 'Reload',
          shortcut: 'Ctrl+R',
          onSelect: () => handleReload(false),
        },
        {
          type: 'item',
          label: 'Force Reload',
          shortcut: 'Ctrl+Shift+R',
          onSelect: () => handleReload(true),
        },
        { type: 'divider' },
        {
          type: 'item',
          label: 'Actual Size',
          shortcut: 'Ctrl+0',
          onSelect: () => handleZoom('actual-size'),
        },
        {
          type: 'item',
          label: 'Zoom In',
          shortcut: 'Ctrl++',
          onSelect: () => handleZoom('zoom-in'),
        },
        {
          type: 'item',
          label: 'Zoom Out',
          shortcut: 'Ctrl+-',
          onSelect: () => handleZoom('zoom-out'),
        },
        { type: 'divider' },
        {
          type: 'item',
          label: 'Toggle Full Screen',
          shortcut: 'F11',
          onSelect: handleToggleFullscreen,
        },
      ],
    },
    {
      key: 'WINDOW',
      label: 'Window',
      items: [
        {
          type: 'item',
          label: 'Minimize',
          shortcut: 'Ctrl+M',
          onSelect: () => {
            closeAllMenus();
            sendElectronCommand('minimize');
          },
        },
        {
          type: 'item',
          label: 'Close',
          shortcut: 'Ctrl+W',
          onSelect: () => {
            closeAllMenus();
            sendElectronCommand('close');
          },
        },
      ],
    },
  ];

  return (
    <header className="app-drag relative z-50 h-9 w-full shrink-0 bg-[#121212] border-b border-white/[0.06] flex items-center justify-between pl-2.5 pr-0 select-none">
      {/* Top-Left: Bold Journal Title Only */}
      <div className="flex items-center min-w-0">
        <span className="text-[13px] font-bold tracking-tight text-zinc-400 leading-none">
          Journal
        </span>
      </div>

      {/* Top-Right: Menu (=) + Minimize + Maximize/Restore + Close */}
      <div className="app-no-drag flex items-center h-full shrink-0">
        <div ref={menuContainerRef} className="relative h-full flex items-center">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Application menu"
            title="Menu"
            className={`h-full w-10 flex items-center justify-center transition-colors cursor-pointer ${
              menuOpen
                ? 'bg-white/[0.08] text-white'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
            }`}
          >
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 flex flex-col items-center justify-center gap-[4px]"
            >
              <span className="w-[14px] h-[1.5px] rounded-full bg-current" />
              <span className="w-[14px] h-[1.5px] rounded-full bg-current" />
            </span>
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Application menu"
              onMouseLeave={scheduleClearCategory}
              className="absolute top-full right-0 mt-1 w-40 rounded-xl bg-[#1C1C1F] border border-white/[0.08] shadow-2xl py-1.5 z-50"
            >
              {categories.map((cat) => {
                const isActive = activeCategory === cat.key;
                return (
                  <div
                    key={cat.key}
                    className="relative px-1"
                    onMouseEnter={() => openCategory(cat.key)}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={isActive}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => openCategory(cat.key)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-white/[0.08] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    </button>

                    {isActive && (
                      <div
                        role="menu"
                        aria-label={`${cat.label} submenu`}
                        onMouseEnter={() => openCategory(cat.key)}
                        className="absolute top-0 right-full mr-1 min-w-[205px] rounded-xl bg-[#1C1C1F] border border-white/[0.08] shadow-2xl py-1.5 px-1 z-50"
                      >
                        <div aria-hidden="true" className="absolute inset-y-0 -right-2 w-2" />
                        {cat.items.map((entry, idx) => {
                          if (entry.type === 'divider') {
                            return (
                              <div
                                key={`${cat.key}-div-${idx}`}
                                className="border-t border-white/[0.08] my-1 mx-1.5"
                              />
                            );
                          }
                          return (
                            <button
                              key={`${cat.key}-${entry.label}`}
                              type="button"
                              role="menuitem"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={entry.onSelect}
                              className="w-full flex items-center justify-between gap-4 px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer text-left"
                            >
                              <span className="font-medium whitespace-nowrap">{entry.label}</span>
                              {entry.shortcut && (
                                <span className="font-mono text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                                  {entry.shortcut}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => sendElectronCommand('minimize')}
          aria-label="Minimize"
          title="Minimize"
          className="h-full w-11 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Minus className="h-[14px] w-[14px]" />
        </button>

        <button
          type="button"
          onClick={() => sendElectronCommand('maximize-toggle')}
          aria-label="Maximize or Restore"
          title="Maximize"
          className="h-full w-11 flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Square className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={() => sendElectronCommand('close')}
          aria-label="Close"
          title="Close"
          className="h-full w-11 flex items-center justify-center text-zinc-400 hover:bg-red-500/80 hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-[14px] w-[14px]" />
        </button>
      </div>
    </header>
  );
}
