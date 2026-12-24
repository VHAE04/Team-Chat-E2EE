export const BAR_CSS = `
[hidden] { display: none !important; }
button[aria-disabled="true"] { opacity: 0.55; cursor: default; }
.bar {
  margin: 0 0 6px;
  padding: 6px 10px;
  border: 1px solid var(--tce-line);
  border-radius: 6px;
  background: var(--tce-bg);
}
.bar[data-state="on"] { border-color: var(--tce-ok); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.status { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere; }
.bar[data-state="on"] .status { color: var(--tce-ok); font-weight: 600; }
.status bdi { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
.hint { flex: 1 1 100%; margin: 0; font-size: 12px; line-height: 16px; color: var(--tce-fg-soft); }
.actions { display: flex; flex-wrap: wrap; gap: 4px 6px; }

.switch {
  display: inline-flex; align-items: center; gap: 6px;
  min-width: 96px; border-color: transparent; background: none; padding: 3px 4px; font-weight: 600;
}
.track {
  position: relative; flex: none; width: 36px; height: 20px;
  border: 2px solid var(--tce-fg-soft); border-radius: 10px; background: var(--tce-bg);
}
.track::after {
  content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px;
  border-radius: 50%; background: var(--tce-fg-soft); transition: left 120ms ease;
}
.switch[aria-checked="true"] { color: var(--tce-ok); }
.switch[aria-checked="true"] .track { border-color: var(--tce-ok); background: var(--tce-ok); }
.switch[aria-checked="true"] .track::after { left: 18px; background: var(--tce-bg); }

.secure { margin-top: 6px; }
.secure-row { display: flex; align-items: flex-end; gap: 6px; }
textarea {
  display: block; width: 100%; min-width: 0; resize: none;
  padding: 6px 8px; border: 1px solid var(--tce-line); border-radius: 4px;
  background: var(--tce-bg); color: var(--tce-fg);
}
textarea::placeholder { color: var(--tce-fg-soft); opacity: 1; }
.secure textarea {
  flex: 1; border: 2px solid var(--tce-ok);
  field-sizing: content; min-height: 36px; max-height: 176px; overflow-y: auto; overflow-wrap: anywhere;
}
/* The green frame gets thicker instead of the usual ring, which would run into the line below. */
.secure textarea:focus-visible { outline: 2px solid var(--tce-ok); outline-offset: 0; }
.secure textarea:read-only { opacity: 0.7; }
.help { margin: 6px 0 0; font-size: 12px; line-height: 16px; color: var(--tce-fg-soft); }
.error { margin: 4px 0 0; color: var(--tce-error); overflow-wrap: anywhere; }
.error:empty { display: none; }

.panel {
  margin-top: 6px; padding: 8px; max-height: min(50vh, 400px); overflow-y: auto;
  border: 1px solid var(--tce-line); border-radius: 4px; background: var(--tce-bg-soft);
}
.panel label.title { display: block; margin-bottom: 4px; font-weight: 600; }
.panel textarea { height: 84px; font-size: 12px; line-height: 16px; }
.panel .actions { margin-top: 6px; align-items: center; }
.panel p { margin: 6px 0 0; }
.file {
  position: relative; display: inline-flex; align-items: center; min-height: 28px; padding: 3px 10px;
  border: 1px solid var(--tce-line); border-radius: 4px; background: var(--tce-bg); cursor: pointer;
}
.file input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
.file:focus-within { outline: 2px solid var(--tce-focus); outline-offset: 1px; }
.keys { list-style: none; margin: 8px 0 0; padding: 0; }
.keys li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 4px 0; border-top: 1px solid var(--tce-line); }
.keys .mono { flex: 1 1 200px; overflow-wrap: anywhere; }
.keys .warning { flex: 1 1 100%; color: var(--tce-error); }
.quiet { border-color: transparent; background: none; color: var(--tce-fg-soft); font-size: 12px; }
.report { list-style: none; margin: 4px 0 0; padding: 0; font-size: 12px; line-height: 18px; }
`;
