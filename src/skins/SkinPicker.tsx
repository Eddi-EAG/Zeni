import { Sheet } from '../ui/kit'
import { buzz } from '../lib/fx'
import { SKINS, setSkin, useSkin, type SkinId } from './skin'

/**
 * Sélecteur de skins, façon vestiaire de jeu vidéo : une carte par skin avec son aperçu,
 * « Équipé » sur celle en cours. Toucher une carte l'équipe tout de suite.
 */
export function SkinPicker({ onClose }: { onClose: () => void }) {
  const skin = useSkin()
  return (
    <Sheet title="Skins" onClose={onClose}>
      <p className="muted skin-intro">Change l’apparence de toute l’appli. Tes données ne bougent pas.</p>
      <div className="skin-grid">
        {SKINS.map((s, i) => (
          <button
            key={s.id}
            className={`skin-card st ${skin === s.id ? 'on' : ''}`}
            style={{ ['--i' as string]: i }}
            aria-pressed={skin === s.id}
            onClick={() => { if (skin !== s.id) { buzz([10, 30, 16]); setSkin(s.id) } }}
          >
            <Preview id={s.id} />
            <span className="skin-name">{s.name}<em>{s.tag}</em></span>
            <span className="skin-blurb">{s.blurb}</span>
            <span className="skin-state">{skin === s.id ? 'Équipé' : 'Équiper'}</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/** Mini écran d'accueil dessiné dans les couleurs du skin, quel que soit le skin en cours. */
function Preview({ id }: { id: SkinId }) {
  return (
    <span className={`skin-prev prev-${id}`} aria-hidden="true">
      <span className="pv-bg" />
      <span className="pv-label">reste aujourd’hui</span>
      <span className="pv-num">23,40 €</span>
      <span className="pv-viz">
        {id === 'neon' && <svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d="M0 4 L15 7 L30 9 L45 14 L60 15 L70 18" stroke="#4dffb4" strokeWidth="1.6" fill="none" /><path d="M0 4 L100 28" stroke="#a39cc4" strokeWidth=".6" strokeDasharray="2 3" fill="none" /></svg>}
        {id === 'givre' && <svg viewBox="0 0 40 40"><defs><linearGradient id="pvg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff6a8d" /><stop offset="1" stopColor="#7c5cff" /></linearGradient></defs><circle cx="20" cy="20" r="15" stroke="rgba(255,255,255,.12)" strokeWidth="5" fill="none" /><circle cx="20" cy="20" r="15" stroke="url(#pvg)" strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray="94" strokeDashoffset="30" transform="rotate(-90 20 20)" /></svg>}
        {id === 'lavande' && [30, 50, 90, 20, 65, 45, 55].map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i === 6 ? 't' : ''} />)}
        {id === 'mosaique' && [3, 5, 2, 6, 4, 7, 1, 4, 5, 3, 6, 2, 4, 5].map((h, i) => <i key={i}>{Array.from({ length: h }, (_, k) => <b key={k} />)}</i>)}
      </span>
    </span>
  )
}
