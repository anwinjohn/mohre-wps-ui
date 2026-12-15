import React, { useState } from 'react';
import { Download, ImageOff, Maximize2 } from 'lucide-react';
import type { ScreenshotAsset } from '../shared/bugReportTypes';
import { assetBytes, assetSrc, fmtBytes } from '../shared/format';
import { Modal } from './Modal';

function Card({
  label,
  hint,
  asset,
}: {
  label: string;
  hint: string;
  asset?: ScreenshotAsset | null;
}) {
  const [zoom, setZoom] = useState(false);
  const [actual, setActual] = useState(false);
  if (!asset)
    return (
      <figure className="ad-shot empty">
        <ImageOff aria-hidden="true" />
        <figcaption>
          <strong>{label}</strong>
          <span>Not provided</span>
        </figcaption>
      </figure>
    );
  const src = assetSrc(asset);
  return (
    <figure className="ad-shot">
      <button
        type="button"
        className="ad-shot-img"
        onClick={() => setZoom(true)}
        aria-label={`Open ${label} full size`}
      >
        <img src={src} alt={`${label}: ${asset.fileName}`} />
        <span className="ad-zoom">
          <Maximize2 aria-hidden="true" />
        </span>
      </button>
      <figcaption>
        <strong>{label}</strong>
        <span>{hint}</span>
        <small>
          {asset.fileName} · {asset.mimeType}
          {asset.base64 ? ` · ${fmtBytes(assetBytes(asset))}` : ''}
        </small>
        <a className="ad-btn ghost" href={src} download={asset.fileName}>
          <Download aria-hidden="true" /> Download
        </a>
      </figcaption>
      {zoom && (
        <Modal
          title={`${label} — ${asset.fileName}`}
          onClose={() => setZoom(false)}
          wide
        >
          <div className="ad-lightbox">
            <img
              src={src}
              alt={asset.fileName}
              className={actual ? 'actual' : ''}
            />
          </div>
          <footer className="ad-modal-foot">
            <button
              type="button"
              className="ad-btn ghost"
              data-autofocus
              onClick={() => setActual(!actual)}
            >
              {actual ? 'Fit to window' : 'Actual size'}
            </button>
            <a className="ad-btn" href={src} download={asset.fileName}>
              <Download aria-hidden="true" /> Download
            </a>
          </footer>
        </Modal>
      )}
    </figure>
  );
}

export function ScreenshotPanel({
  uploaded,
  application,
}: {
  uploaded?: ScreenshotAsset | null;
  application?: ScreenshotAsset | null;
}) {
  return (
    <div className="ad-shots">
      <Card
        label="Application capture"
        hint="Auto-captured page when the report was opened"
        asset={application}
      />
      <Card
        label="User upload"
        hint="Attached by the reporter"
        asset={uploaded}
      />
    </div>
  );
}
