import { useEffect, useState } from 'react';
import { db } from '../db/schema';

export interface LoadedMedia {
  url: string;
  mimeType: string;
}

/** Object URL for a stored media blob; revoked when the id changes or the component unmounts. */
export function useMediaUrl(mediaId: string | undefined): LoadedMedia | null | undefined {
  const [state, setState] = useState<LoadedMedia | null | undefined>(undefined);
  useEffect(() => {
    if (!mediaId) {
      setState(null);
      return;
    }
    let url: string | undefined;
    let cancelled = false;
    setState(undefined);
    db.media.get(mediaId).then((m) => {
      if (cancelled) return;
      if (!m) return setState(null);
      url = URL.createObjectURL(m.blob);
      setState({ url, mimeType: m.mimeType });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [mediaId]);
  return state;
}
