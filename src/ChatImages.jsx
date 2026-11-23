import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import Modal from "./Modal.jsx";
import { locale, t } from "./i18n.jsx";

function validImageUrl(value) {
  if (
    !/^https:\/\/[^/?#]/i.test(value) ||
    /[\s\x00-\x1f\x7f<>\\]|\[\/?img\]/i.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

function ExternalLinkTo({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      {children}
    </a>
  );
}

function ChatImage({ src }) {
  const [failed, setFailed] = useState(false);
  return (
    <ExternalLinkTo href={src}>
      {failed ? (
        t("Image unavailable · Open original")
      ) : (
        <img
          className="chat-image"
          src={src}
          alt={t("Shared image")}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
    </ExternalLinkTo>
  );
}

export function MessageBody({ body }) {
  // Split out complete tags first so adjacent images and links stay separate.
  const parts = body.split(/(\[img\](?:(?!\[img\])\S)+?\[\/img\])/gi);
  return (
    <div className="message-body">
      {parts.map((part, index) => {
        if (index % 2 === 1) {
          const src = part.slice("[img]".length, -"[/img]".length);
          return validImageUrl(src) ? (
            <ChatImage key={index + src} src={src} />
          ) : (
            part
          );
        }
        return part.split(/(https:\/\/[^\s<>]+)/g).map((text, i) =>
          i % 2 === 1 ? (
            <ExternalLinkTo href={text} key={i}>
              {text}
            </ExternalLinkTo>
          ) : (
            text
          ),
        );
      })}
    </div>
  );
}

export function InsertImageDialog({ onClose, onInsert }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  return (
    <Modal title={t("Insert image")} onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={(event) => {
          event.preventDefault();
          const src = url.trim();
          if (!validImageUrl(src)) {
            setError(true);
            return;
          }
          onInsert(`[img]${src}[/img]`);
        }}
      >
        <ExternalLinkTo
          href={
            locale() === "zh-CN"
              ? "https://postimages.org/zh-cn/"
              : "https://postimages.org/"
          }
        >
          {t("Upload to Postimages")}{" "}
          <ExternalLink size={14} aria-hidden="true" />
        </ExternalLinkTo>
        <p>
          {t(
            "Paste the direct link from your image host. You can also type [img]https://…[/img] in your message.",
          )}
        </p>
        <label className="field">
          <span>{t("Direct image link")}</span>
          <input
            type="url"
            required
            placeholder="https://"
            aria-invalid={error || undefined}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setError(false);
            }}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {t("Enter a valid HTTPS image link without login details.")}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button className="button primary">{t("Insert into message")}</button>
        </div>
      </form>
    </Modal>
  );
}
