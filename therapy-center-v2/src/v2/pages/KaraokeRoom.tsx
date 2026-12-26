import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { kidsApi, karaokeApi, type KaraokeSong, type KaraokeRoomData } from '../../api/client';
import { useTherapistLinks } from '../../hooks/useTherapistLinks';
import { useTherapist } from '../../contexts/TherapistContext';
import Icon from '../Icon';
import './games-room.css';
import './karaoke-room.css';

// The painted stage (GPT Image, 2026-12-26). The smaller one for phones.
const STAGE = `${import.meta.env.BASE_URL}karaoke/${typeof window !== 'undefined' && window.innerWidth < 700 ? 'stage-sm' : 'stage'}.jpg`;

/**
 * חדר הקריוקי — the songs live on YouTube and play here in an embedded player.
 * Open to everyone with the kid (admins, therapists, parents): search YouTube or paste a link,
 * keep the songs you found ("השירים שלנו"), and see who sang what and when.
 * Server: /kids/:kidId/karaoke/* (services/karaoke.js), data in kidKaraoke/{kidId}.
 */
export default function KaraokeRoom() {
  const { kidId } = useParams<{ kidId: string }>();
  const links = useTherapistLinks();
  const { isParentView } = useTherapist();
  const qc = useQueryClient();
  const stageRef = useRef<HTMLDivElement>(null);

  const [now, setNow] = useState<KaraokeSong | null>(null);
  const [q, setQ] = useState('');
  const [addWord, setAddWord] = useState(true);
  const [tab, setTab] = useState<'songs' | 'history'>('songs');

  const kidQuery = useQuery({ queryKey: ['kid', kidId], queryFn: () => kidsApi.getById(kidId!), enabled: !!kidId });
  const roomQuery = useQuery({ queryKey: ['karaoke', kidId], queryFn: () => karaokeApi.get(kidId!), enabled: !!kidId });
  const kid = kidQuery.data?.data;
  const room: KaraokeRoomData = roomQuery.data?.data || { songs: [], history: [] };
  const isSaved = (id: string) => room.songs.some((s) => s.videoId === id);

  const setRoom = (r?: { data?: KaraokeRoomData }) => { if (r?.data) qc.setQueryData(['karaoke', kidId], r); };
  const save = useMutation({ mutationFn: (s: KaraokeSong) => karaokeApi.save(kidId!, s), onSuccess: setRoom });
  const remove = useMutation({ mutationFn: (id: string) => karaokeApi.remove(kidId!, id), onSuccess: setRoom });
  const logPlay = useMutation({ mutationFn: (s: KaraokeSong) => karaokeApi.logPlay(kidId!, s), onSuccess: setRoom });
  const clearHistory = useMutation({ mutationFn: () => karaokeApi.clearHistory(kidId!), onSuccess: setRoom });

  const search = useMutation({
    mutationFn: async (text: string) => {
      const isLink = /youtu\.?be/.test(text);
      const query = addWord && !isLink && !/קריוקי|karaoke/i.test(text) ? `${text} קריוקי` : text;
      const r = await karaokeApi.search(kidId!, query);
      if (!r.success) throw new Error(r.error);
      return r.data || [];
    },
  });

  const play = (s: KaraokeSong) => {
    setNow(s);
    logPlay.mutate(s);
    requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (text) search.mutate(text);
  };

  const fullScreen = () => {
    const el = stageRef.current?.querySelector('.kr-frame') as HTMLElement | null;
    el?.requestFullscreen?.().catch(() => {});
  };

  if (kidQuery.isLoading) return <div className="empty-state"><p>טוען…</p></div>;
  if (!kid) return <div className="empty-state"><p>הילד לא נמצא.</p></div>;

  const results = search.data || [];

  return (
    <div className={`gr kr${isParentView ? ' gr-bare' : ''}`}>
      <div className="gr-head">
        <Link to={links.kidDetail(kid.id)} className="gr-back" aria-label="חזרה לכרטיס הילד"><Icon name="back" /></Link>
        <div className="gr-title">
          <h1>חדר הקריוקי</h1>
          <span>{kid.name}</span>
        </div>
      </div>

      {/* The stage */}
      <div
        ref={stageRef}
        className="kr-stage"
        style={{ '--kr-stage': `url(${STAGE})` } as React.CSSProperties}
      >
        {now ? (
          <>
            <div className="kr-frame">
              <iframe
                key={now.videoId}
                src={`https://www.youtube-nocookie.com/embed/${now.videoId}?autoplay=1&rel=0&playsinline=1&modestbranding=1`}
                title={now.title}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
            <div className="kr-now">
              <div className="kr-now-text">
                <b>{now.title}</b>
                <span>{now.channel}</span>
              </div>
              <div className="kr-now-actions">
                {isSaved(now.videoId) ? (
                  <span className="kr-saved-tag"><Icon name="star" /> בשירים שלנו</span>
                ) : (
                  <button type="button" className="kr-btn kr-btn-gold" disabled={save.isPending} onClick={() => save.mutate(now)}>
                    <Icon name="star" /> שמירה לשירים שלנו
                  </button>
                )}
                <button type="button" className="kr-btn" onClick={fullScreen}>מסך מלא</button>
                <button type="button" className="kr-btn" onClick={() => setNow(null)} aria-label="סגירת השיר"><Icon name="close" /></button>
              </div>
            </div>
            <a className="kr-yt-link" href={`https://www.youtube.com/watch?v=${now.videoId}`} target="_blank" rel="noreferrer">
              השיר לא מתנגן? לפתוח ביוטיוב
            </a>
          </>
        ) : (
          <div className="kr-empty-stage">
            <b>הבמה מחכה ל{kid.name}</b>
            <span>מחפשים שיר או בוחרים מהשירים שלנו, ומתחילים לשיר.</span>
          </div>
        )}
      </div>

      {/* Search */}
      <form className="nb-card kr-search" onSubmit={onSearch}>
        <div className="kr-search-row">
          <input
            className="kr-input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="שם השיר או קישור"
            aria-label="חיפוש שיר ביוטיוב"
            enterKeyHint="search"
          />
          <button type="submit" className="nb-btn kr-search-btn" disabled={search.isPending || !q.trim()}>
            <Icon name="search" /> {search.isPending ? 'מחפש…' : 'חיפוש'}
          </button>
        </div>
        <label className="kr-check">
          <input type="checkbox" checked={addWord} onChange={(e) => setAddWord(e.target.checked)} />
          לחפש גרסאות קריוקי (עם המילים על המסך)
        </label>
        {search.isError && <p className="kr-error">{(search.error as Error).message || 'החיפוש נכשל'}</p>}
        {search.isSuccess && results.length === 0 && <p className="kr-hint">לא נמצאו שירים. אפשר לנסות מילים אחרות.</p>}
        {results.length > 0 && (
          <ul className="kr-results">
            {results.map((s) => (
              <li key={s.videoId} className={`kr-result${now?.videoId === s.videoId ? ' is-now' : ''}`}>
                <button type="button" className="kr-result-play" onClick={() => play(s)}>
                  <span className="kr-thumb"><img src={s.thumb} alt="" loading="lazy" /><span className="kr-thumb-play"><Icon name="play" /></span></span>
                  <span className="kr-result-text"><b>{s.title}</b><span>{s.channel}</span></span>
                </button>
                <button
                  type="button"
                  className={`kr-star${isSaved(s.videoId) ? ' is-on' : ''}`}
                  aria-label={isSaved(s.videoId) ? 'שמור בשירים שלנו' : 'שמירה לשירים שלנו'}
                  title={isSaved(s.videoId) ? 'שמור בשירים שלנו' : 'שמירה לשירים שלנו'}
                  disabled={isSaved(s.videoId) || save.isPending}
                  onClick={() => save.mutate(s)}
                >
                  <Icon name="star" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      {/* Saved songs + history */}
      <div className="kr-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'songs'} className={tab === 'songs' ? 'is-on' : ''} onClick={() => setTab('songs')}>
          השירים שלנו{room.songs.length ? ` · ${room.songs.length}` : ''}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'is-on' : ''} onClick={() => setTab('history')}>
          שרנו לאחרונה
        </button>
      </div>

      {tab === 'songs' && (
        room.songs.length === 0 ? (
          <div className="nb-card gr-empty">
            <span className="gr-empty-ico">⭐</span>
            <p>עוד אין שירים שמורים. מצאתם שיר טוב? לוחצים על הכוכב והוא נשמר כאן.</p>
          </div>
        ) : (
          <ul className="kr-songs">
            {room.songs.map((s) => (
              <li key={s.videoId} className={`nb-card kr-song${now?.videoId === s.videoId ? ' is-now' : ''}`}>
                <button type="button" className="kr-song-play" onClick={() => play(s)}>
                  <span className="kr-thumb"><img src={s.thumb} alt="" loading="lazy" /><span className="kr-thumb-play"><Icon name="play" /></span></span>
                  <b>{s.title}</b>
                </button>
                <div className="kr-song-foot">
                  <span>{s.addedBy ? `נשמר ע״י ${s.addedBy}` : ''}</span>
                  <button
                    type="button"
                    className="kr-remove"
                    aria-label={`הסרת ${s.title}`}
                    title="הסרה מהשירים שלנו"
                    onClick={() => { if (confirm(`להסיר את "${s.title}" מהשירים שלנו?`)) remove.mutate(s.videoId); }}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'history' && (
        room.history.length === 0 ? (
          <div className="nb-card gr-empty">
            <span className="gr-empty-ico">🎶</span>
            <p>עוד לא שרו כאן. כל שיר שמתנגן נרשם כאן עם התאריך.</p>
          </div>
        ) : (
          <div className="nb-card kr-history">
            <ul>
              {room.history.map((h, i) => (
                <li key={`${h.videoId}-${h.at}-${i}`}>
                  <button type="button" className="kr-history-row" onClick={() => play(h)}>
                    <img src={h.thumb} alt="" loading="lazy" />
                    <span className="kr-history-text">
                      <b>{h.title}</b>
                      <span>{formatWhen(h.at)}{h.by ? ` · ${h.by}` : ''}</span>
                    </span>
                    <Icon name="play" />
                  </button>
                </li>
              ))}
            </ul>
            {!isParentView && (
              <button
                type="button"
                className="nb-btn-ghost sm kr-clear"
                disabled={clearHistory.isPending}
                onClick={() => { if (confirm('למחוק את כל ההיסטוריה?')) clearHistory.mutate(); }}
              >
                ניקוי ההיסטוריה
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}

function formatWhen(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const today = new Date();
  const time = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `היום, ${time}`;
  const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `אתמול, ${time}`;
  return `${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' })}, ${time}`;
}
