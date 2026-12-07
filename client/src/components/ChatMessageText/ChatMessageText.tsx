import { useState } from 'react';
import type { ComponentProps } from 'react';
import Markdown from 'react-markdown';
import styles from './ChatMessageText.module.css';

type TProps = {
  text: string;
  className?: string;
  markdown?: boolean;
};

type TLinkProps = {
  url: string;
};

const MARKDOWN_LINK = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
const URL_SPLIT = /(https?:\/\/[^\s)\]>]*[^\s)\]>.,;:!?])/;
const BARE_URL = /(?<![(<[])(https?:\/\/[^\s)\]>]*[^\s)\]>.,;:!?])/g;

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const originOf = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

const ChatLink = ({ url }: TLinkProps) => {
  const [iconFailed, setIconFailed] = useState(false);
  const host = hostOf(url);
  const origin = originOf(url);

  return (
    <a className={styles.link} href={url} target="_blank" rel="noopener noreferrer" title={host} aria-label={host}>
      {iconFailed || !origin ? (
        <span className={styles.fallbackIcon}>🌐</span>
      ) : (
        <img className={styles.icon} src={`${origin}/favicon.ico`} alt="" onError={() => setIconFailed(true)} />
      )}
    </a>
  );
};

const MarkdownLink = ({ href }: ComponentProps<'a'>) => <ChatLink url={href ?? ''} />;

// Renders message text, turning every URL into a compact favicon link that shows only the site address on hover.
// With `markdown` the text is rendered as markdown (used for assistant answers).
const ChatMessageText = ({ text, className, markdown = false }: TProps) => {
  if (markdown) {
    // Bare URLs are wrapped as markdown links so they get the same compact rendering
    const source = text.replace(BARE_URL, '[$1]($1)');
    return (
      <div className={className}>
        <div className={styles.markdown}>
          <Markdown components={{ a: MarkdownLink }}>{source}</Markdown>
        </div>
      </div>
    );
  }

  const parts = text.replace(MARKDOWN_LINK, '$1').split(URL_SPLIT);
  return (
    <p className={className}>
      {parts.map((part, index) => {
        if (index % 2 === 1) return <ChatLink key={index} url={part} />;
        // Whitespace between two links is dropped so consecutive sources sit in one row
        const betweenLinks = index > 0 && index < parts.length - 1 && part.trim() === '';
        return betweenLinks ? null : part;
      })}
    </p>
  );
};

export default ChatMessageText;
