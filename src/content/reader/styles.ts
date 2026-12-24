import { BASE_CSS } from '../ui/theme';

export const MESSAGE_CSS = `${BASE_CSS}
:host { max-width: 100%; text-align: start; user-select: text; }
.label { font-size: 12px; line-height: 16px; font-weight: 600; margin-bottom: 2px; color: var(--tce-fg-soft); }
.ok .label { color: var(--tce-ok); }
.error .label { color: var(--tce-error); }
.key .label { color: var(--tce-key); }
.text { white-space: pre-wrap; overflow-wrap: anywhere; }
.text a { color: var(--tce-key); text-decoration: underline; }
.cipher {
  margin-top: 4px; padding: 6px 8px; max-height: 160px; overflow: auto;
  border: 1px solid var(--tce-line); border-radius: 4px;
  background: var(--tce-bg-soft); color: var(--tce-fg-soft);
  font-size: 12px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere;
}
.fingerprint { margin: 4px 0; font-weight: 600; overflow-wrap: break-word; }
.beside {
  margin-top: 6px; padding-top: 4px; max-height: 160px; overflow: auto; border-top: 1px dashed var(--tce-line);
  color: var(--tce-fg-soft); white-space: pre-wrap; overflow-wrap: anywhere;
}
.hint { font-size: 12px; line-height: 16px; color: var(--tce-fg-soft); }
.use { margin-top: 6px; }
.status > div { margin-top: 6px; overflow-wrap: anywhere; }
.status .warning {
  padding: 6px 8px; border: 1px solid var(--tce-error); border-radius: 4px;
  background: var(--tce-error-bg); color: var(--tce-error);
}
.status .failure { color: var(--tce-error); }
[hidden] { display: none !important; }
`;
