interface Props {
  /** De 0 à 1. Sans elle, la barre va et vient : rien ne dit où en est la lecture. */
  share?: number;
}

/** Barre d'attente. Le texte voisin dit ce qui se passe : elle est muette pour un lecteur d'écran. */
export function Waiting({ share }: Props) {
  return (
    <div class="waiting" aria-hidden="true">
      <i style={share === undefined ? undefined : { width: `${share * 100}%`, animation: 'none' }} />
    </div>
  );
}
