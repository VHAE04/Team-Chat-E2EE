import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MockMessage } from './protocol';

/**
 * Message HTML as React elements rather than innerHTML: React then owns every node of the text and
 * fails loudly when somebody else removed or replaced one of them.
 */
function toReact(node: Node, key: number): ReactNode {
  if (node instanceof Text) return node.data;
  if (!(node instanceof HTMLElement)) return null;
  const props: Record<string, unknown> = { key };
  if (node instanceof HTMLAnchorElement) Object.assign(props, { href: node.href, rel: 'noreferrer', target: '_blank' });
  for (const [attribute, prop] of Object.entries(KEPT)) {
    const value = node.getAttribute(attribute);
    if (value !== null) props[prop] = value;
  }
  const children = [...node.childNodes].map(toReact);
  const element = createElement(node.localName, props, ...children);
  return node.localName === 'pre' ? <CodeBox key={key}>{element}</CodeBox> : element;
}

const CODE_PARTS_APART = new URLSearchParams(location.search).get('codeParts') === 'apart';

/** The attributes that Teams' code blocks have, under the names React knows them by. */
const KEPT: Record<string, string> = { class: 'className', id: 'id', itemtype: 'itemType', itemid: 'itemID' };

/**
 * A code block as Teams shows it. The language element and the kind of the button are known; the
 * names of the rest are made up, and must not be ones the extension could look for. Whether
 * something holds the two parts together is not known either, so the page can show it both ways.
 */
function CodeBox({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const copy = () => void navigator.clipboard.writeText(body.current?.querySelector('code')?.textContent ?? '');
  const parts = (
    <>
      <div className="xq-top">
        <span data-tid="code-block-editor-deserialized-language">Plain Text</span>
        <button type="button" onClick={copy}>
          Copy
        </button>
      </div>
      <div className="xq-body" ref={body}>
        <span className="xq-count">1</span>
        {children}
      </div>
    </>
  );
  return CODE_PARTS_APART ? parts : <div className="xq-shell">{parts}</div>;
}

function Body({ html }: { html: string }) {
  return useMemo(() => [...new DOMParser().parseFromString(html, 'text/html').body.childNodes].map(toReact), [html]);
}

function Bubble({ message }: { message: MockMessage }) {
  const { mid, quote } = message;
  const kind = message.mine ? 'fui-ChatMyMessage' : 'fui-ChatMessage';
  const inner = (
    <>
      {quote && (
        <div role="group" data-message-object="">
          <div data-tid="quoted-reply-card">
            <span>{quote.author}</span>
            <div>{quote.text}</div>
          </div>
        </div>
      )}
      <Body html={message.html} />
    </>
  );
  return (
    <div className={kind}>
      <span data-tid="message-author-name" id={`author-${mid}`}>
        {message.author}
      </span>
      <time id={`timestamp-${mid}`} dateTime={message.time}>
        {message.time.slice(11, 16)}
      </time>
      {message.edited && <span className="edited">Edited</span>}
      <div data-tid="chat-pane-message" data-mid={mid} id={`message-body-${mid}`} className="bubble">
        <button type="button" data-tid="message-actions-menu-hidden-button" aria-label="More options" />
        <div id={`content-${mid}`} data-message-content="">
          {message.copilotLayer ? <div data-ask-copilot-content="">{inner}</div> : inner}
        </div>
        <div className={`${kind}__reactions`} />
      </div>
    </div>
  );
}

/** One row of the virtual list: a spacer of the same height takes its place while it is off screen. */
function Row({ message, viewport }: { message: MockMessage; viewport: HTMLElement | null }) {
  const element = useRef<HTMLDivElement>(null);
  const height = useRef(60);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (!element.current || !viewport) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (!entry.isIntersecting) height.current = entry.boundingClientRect.height;
        setVisible(entry.isIntersecting);
      },
      { root: viewport, rootMargin: '150px 0px' },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [visible, viewport]);
  if (!visible) return <div key="spacer" ref={element} style={{ height: height.current }} />;
  return (
    <div key="item" ref={element} data-tid="chat-pane-item">
      <Bubble message={message} />
    </div>
  );
}

export function MessagePane({ messages, mounted }: { messages: MockMessage[]; mounted: boolean }) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const count = messages.length;
  useLayoutEffect(() => {
    if (viewport && mounted) viewport.scrollTop = viewport.scrollHeight;
  }, [viewport, count, mounted]);
  return (
    <div data-tid="message-pane-body" className="pane">
      <div data-tid="message-pane-list-viewport" ref={setViewport} className="viewport">
        <div data-tid="message-pane-list-runway" id="chat-pane-list">
          {mounted && messages.map((message) => <Row key={message.mid} message={message} viewport={viewport} />)}
        </div>
      </div>
    </div>
  );
}
