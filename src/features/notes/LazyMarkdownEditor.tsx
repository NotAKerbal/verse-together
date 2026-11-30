"use client";

import { useEffect, useRef, useState, type ComponentProps, type ComponentType } from "react";

type EditorModule = typeof import("./MarkdownEditor");
type EditorProps = ComponentProps<EditorModule["default"]>;

const TYPING_PAUSE_MS = 600;

let loaded: ComponentType<EditorProps> | null = null;
let loading: Promise<ComponentType<EditorProps>> | null = null;

export function preloadMarkdownEditor(): Promise<ComponentType<EditorProps>> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= import("./MarkdownEditor").then(
    (module) => {
      loaded = module.default;
      return loaded;
    },
    (error) => {
      loading = null;
      throw error;
    }
  );
  return loading;
}

export default function LazyMarkdownEditor(props: EditorProps) {
  const [Loaded, setLoaded] = useState<ComponentType<EditorProps> | null>(() => loaded);
  const [Editor, setEditor] = useState<ComponentType<EditorProps> | null>(() => loaded);
  const [fallbackFocused, setFallbackFocused] = useState(false);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const lastInput = useRef(0);
  const fallbackToken = useRef<number | undefined>(undefined);
  const [handledToken, setHandledToken] = useState<number | undefined>(undefined);
  const focusToken = props.focusToken;

  useEffect(() => {
    if (Editor || focusToken === undefined || focusToken === fallbackToken.current) return;
    const field = fallback.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
    fallbackToken.current = focusToken;
  }, [Editor, focusToken]);

  useEffect(() => {
    if (Loaded) return;
    let live = true;
    preloadMarkdownEditor().then(
      (component) => {
        if (live) setLoaded(() => component);
      },
      () => {}
    );
    return () => {
      live = false;
    };
  }, [Loaded]);

  useEffect(() => {
    if (!Loaded || Editor) return;
    let timer = 0;
    const swapWhenIdle = () => {
      const typing = document.activeElement === fallback.current && Date.now() - lastInput.current < TYPING_PAUSE_MS;
      if (typing) timer = window.setTimeout(swapWhenIdle, 150);
      else {
        setHandledToken(fallbackToken.current);
        setEditor(() => Loaded);
      }
    };
    timer = window.setTimeout(swapWhenIdle, 0);
    return () => window.clearTimeout(timer);
  }, [Loaded, Editor]);

  if (Editor) {
    return (
      <Editor
        {...props}
        focusToken={focusToken === handledToken ? undefined : focusToken}
        autoFocus={props.autoFocus || fallbackFocused}
      />
    );
  }

  return (
    <textarea
      ref={fallback}
      value={props.value}
      onChange={(event) => {
        lastInput.current = Date.now();
        props.onChange(event.target.value);
      }}
      onFocus={() => setFallbackFocused(true)}
      onBlur={() => setFallbackFocused(false)}
      readOnly={props.readOnly}
      aria-label={props.ariaLabel ?? "Note"}
      placeholder={props.placeholder}
      autoFocus={props.autoFocus}
      className="min-h-48 w-full flex-1 resize-none bg-transparent py-1 font-serif text-[1.0625rem] leading-[1.7] text-[color:var(--ink)] outline-none placeholder:text-[color:var(--foreground-muted)]"
    />
  );
}
