import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { kidsApi } from '../../api/client';
import { useTherapistLinks } from '../../hooks/useTherapistLinks';
import { useTherapist } from '../../contexts/TherapistContext';
import { useAuth } from '../../contexts/AuthContext';
import { VIDEOS, formatDuration, videoAsset } from '../../videos/registry';
import type { KidVideoEntry } from '../../types';
import Icon from '../Icon';
import './games-room.css';

const TONES = ['sky', 'mint', 'peach', 'lilac', 'yellow', 'pink'];

/**
 * חדר הסרטונים — the teaching videos for one kid, in all three views.
 * Same shape as the games room, but only the super admin (Michal) sees every video and
 * switches each one on/off for this kid; therapists, parents and other admins see only
 * the ones switched on. The server enforces it too (PUT /kids/:kidId drops `videos`).
 */
export default function VideosRoom() {
  const { kidId } = useParams<{ kidId: string }>();
  const links = useTherapistLinks();
  const { isParentView, isTherapistView } = useTherapist();
  const { user } = useAuth();
  const qc = useQueryClient();
  // Only Michal (the super admin) manages videos; she switches one on for a kid and that kid's parents and therapists see it.
  const canEdit = !isParentView && !isTherapistView && !!user?.isSuperAdmin;

  const kidQuery = useQuery({
    queryKey: ['kid', kidId],
    queryFn: () => kidsApi.getById(kidId!),
    enabled: !!kidId,
  });
  const kid = kidQuery.data?.data;
  const entries: KidVideoEntry[] = (kid?.videos || []).filter(Boolean);
  const isOn = (id: string) => entries.find((x) => x.id === id)?.enabled === true;

  const save = useMutation({
    mutationFn: (videos: KidVideoEntry[]) => kidsApi.update(kidId!, { videos }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kid', kidId] }),
  });

  const toggle = (id: string) => {
    const next = entries.some((e) => e.id === id)
      ? entries.map((e) => (e.id === id ? { ...e, enabled: !isOn(id) } : e))
      : [...entries, { id, enabled: true }];
    save.mutate(next);
  };

  if (kidQuery.isLoading) return <div className="empty-state"><p>טוען…</p></div>;
  if (!kid) return <div className="empty-state"><p>הילד לא נמצא.</p></div>;

  // Everyone else sees only finished videos that are switched on.
  const shown = (canEdit ? VIDEOS : VIDEOS.filter((v) => v.src && isOn(v.id)))
    .slice()
    .sort((a, b) => Number(isOn(b.id)) - Number(isOn(a.id)));
  const videoUrl = (id: string) => `${links.kidDetail(kid.id)}/video/${id}`;

  return (
    <div className={`gr${isParentView ? ' gr-bare' : ''}`}>
      <div className="gr-head">
        <Link to={links.kidDetail(kid.id)} className="gr-back" aria-label="חזרה לכרטיס הילד"><Icon name="back" /></Link>
        <div className="gr-title">
          <h1>חדר הסרטונים</h1>
          <span>{kid.name}</span>
        </div>
      </div>

      {canEdit && (
        <p className="gr-sub">
          סרטונים קצרים ורגועים שמלמדים דבר אחד בכל פעם, לצפייה עם מבוגר לידו.
          מדליקים סרטון לילד — וההורים והמטפלות שלו רואים אותו.
        </p>
      )}

      {shown.length === 0 ? (
        <div className="nb-card gr-empty">
          <span className="gr-empty-ico">🎬</span>
          <p>עוד אין סרטונים פעילים ל{kid.name}.</p>
        </div>
      ) : (
        <ul className="gr-grid">
          {shown.map((v, i) => {
            const on = isOn(v.id);
            const ready = !!v.src;
            return (
              <li key={v.id} className={`nb-card gr-card tone-${TONES[i % TONES.length]}${on ? ' is-on' : ''}`}>
                {ready ? (
                  <Link to={videoUrl(v.id)} className="gr-play-area">
                    {v.poster
                      ? <img className="vr-poster" src={videoAsset(v.poster)} alt="" />
                      : <span className="gr-ico" aria-hidden>{v.icon}</span>}
                    <b>{v.name}</b>
                    <span className="gr-desc">{v.description}</span>
                  </Link>
                ) : (
                  <div className="gr-play-area">
                    <span className="gr-ico" aria-hidden>{v.icon}</span>
                    <b>{v.name}</b>
                    <span className="gr-desc">{v.description}</span>
                  </div>
                )}
                <div className="gr-actions">
                  {ready ? (
                    <Link to={videoUrl(v.id)} className="nb-btn gr-play">
                      <Icon name="play" /> צפו{v.durationSec ? ` · ${formatDuration(v.durationSec)}` : ''}
                    </Link>
                  ) : (
                    <span className="vr-soon">בהכנה</span>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className="gr-switch"
                      role="switch"
                      aria-checked={on}
                      disabled={save.isPending}
                      onClick={() => toggle(v.id)}
                    >
                      <span className="gr-knob" aria-hidden />
                      {on ? `פעיל ל${kid.name}` : 'כבוי'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
