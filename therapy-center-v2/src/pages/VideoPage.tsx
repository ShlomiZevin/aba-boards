import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTherapistLinks } from '../hooks/useTherapistLinks';
import { getVideo, videoAsset } from '../videos/registry';
import Icon from '../v2/Icon';
import './video-page.css';

/**
 * One video, on its own page:  /kid/:kidId/video/:videoId
 * Calm on purpose — never autoplays, one big play button, no "next video",
 * and at the end only "again" or "back", so the child isn't pulled onward.
 */
export default function VideoPage() {
  const { kidId, videoId } = useParams<{ kidId: string; videoId: string }>();
  const links = useTherapistLinks();
  const video = getVideo(videoId || '');
  const ref = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'ended'>('ready');
  // a phone held upright gets the vertical version (chosen when the page opens, so turning it mid-video doesn't restart it)
  const [portrait] = useState(() => typeof window !== 'undefined' && window.matchMedia('(orientation: portrait)').matches);
  useEffect(() => { document.body.classList.add('video-open'); return () => document.body.classList.remove('video-open'); }, []);
  const back = `${links.kidDetail(kidId!)}/videos`;

  const play = () => {
    const el = ref.current;
    if (!el) return;
    if (phase === 'ended') el.currentTime = 0;
    el.play().catch(() => {});
  };

  if (!video || !video.src) {
    return (
      <div className="vp">
        <div className="vp-msg">
          <p>{video ? 'הסרטון עוד בהכנה.' : 'הסרטון לא נמצא.'}</p>
          <Link to={back} className="vp-btn">חזרה לסרטונים</Link>
        </div>
      </div>
    );
  }

  const vertical = portrait && !!video.srcVertical;
  const file = vertical ? video.srcVertical! : video.src;
  const cover = vertical ? video.posterVertical : video.poster;

  return (
    <div className={`vp${vertical ? ' vp-vertical' : ''}`}>
      <div className="vp-top">
        <Link to={back} className="vp-back" aria-label="חזרה לסרטונים"><Icon name="back" /></Link>
        <h1>{video.name}</h1>
      </div>

      <div className="vp-stage">
        <video
          ref={ref}
          className="vp-video"
          src={videoAsset(file)}
          poster={cover ? videoAsset(cover) : undefined}
          playsInline
          preload="metadata"
          controls={phase === 'playing'}
          controlsList="nodownload noplaybackrate"
          disablePictureInPicture
          onPlay={() => setPhase('playing')}
          onEnded={() => setPhase('ended')}
        />
        {phase !== 'playing' && (
          <button type="button" className="vp-cover" onClick={play} aria-label={phase === 'ended' ? 'לראות שוב' : 'לנגן'}>
            <span className="vp-big"><Icon name="play" size={56} /></span>
            <span className="vp-cover-label">{phase === 'ended' ? 'שוב' : 'לצפות'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
