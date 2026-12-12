/** Chiffres qui roulent comme un compteur quand la valeur change. */
const DIGITS = '0123456789'.split('').map((d) => <span key={d}>{d}</span>)

export function Odo({ text }: { text: string }) {
  const chars = [...text]
  return (
    <span className="odo" aria-hidden="true">
      {chars.map((ch, i) => {
        const k = chars.length - i // clé depuis la droite : les unités restent la même colonne
        return /\d/.test(ch) ? (
          <span key={`d${k}`} className="col" style={{ transform: `translateY(${-Number(ch)}em)` }}>{DIGITS}</span>
        ) : (
          <span key={`c${k}${ch}`}>{ch}</span>
        )
      })}
    </span>
  )
}
