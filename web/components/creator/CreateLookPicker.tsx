'use client';
// Étape 1 de la création : logo de l'événement et choix de la thématique du mini-site (3 par univers).
import { useEffect, useMemo } from 'react';
import { Check } from 'lucide-react';
import { ThematiqueThumb } from '../site/ThematiqueThumb';
import { thematiquesOf, universeOf, UNIVERSES, type Thematique } from '../../lib/site/thematiques';

export interface LookChoice { logo: File | null; logoPreview: string | null; thematique: Thematique | null }

export default function CreateLookPicker({ eventType, value, onChange }: { eventType: string; value: LookChoice; onChange: (v: LookChoice) => void }) {
  const universe = universeOf(eventType);
  const list = useMemo(() => thematiquesOf(universe), [universe]);
  // Première thématique proposée par défaut : l'organisateur voit tout de suite qu'il y a un choix à faire.
  useEffect(() => { if (!value.thematique && list[0]) onChange({ ...value, thematique: list[0] }); }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (value.logoPreview) URL.revokeObjectURL(value.logoPreview); }, [value.logoPreview]);

  return (
    <div className="cl-picker">
      <fieldset className="vc-block cl-logo">
        <legend>Logo de l’événement <small>conseillé</small></legend>
        <label className={`cl-logo-drop${value.logoPreview ? ' has-image' : ''}`}>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="vt-sr" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            onChange({ ...value, logo: f, logoPreview: URL.createObjectURL(f) });
          }} />
          {value.logoPreview ? <img src={value.logoPreview} alt="Logo choisi" /> : <span aria-hidden="true">+</span>}
          <small>{value.logoPreview ? 'Changer le logo' : 'Ajouter le logo'}</small>
        </label>
        <p className="muted small">Il apparaît en haut de ton mini-site, sur les billets et dans « Mes événements ». Format carré conseillé, PNG à fond transparent si possible.</p>
        {value.logo && <button type="button" className="btn btn-ghost sm" onClick={() => onChange({ ...value, logo: null, logoPreview: null })}>Retirer le logo</button>}
      </fieldset>

      <fieldset className="vc-block cl-themes">
        <legend>Thématique du mini-site <small>{UNIVERSES[universe].label}</small></legend>
        <p className="muted small">Choisis l’allure de ta page publique. Tu pourras changer de thématique, de couleurs et de polices à tout moment dans « Gérer le mini-site ».</p>
        <ul className="cl-theme-grid" role="radiogroup" aria-label="Thématique du mini-site">
          {list.map((th) => {
            const on = value.thematique?.id === th.id;
            return (
              <li key={th.id}>
                <button type="button" role="radio" aria-checked={on} className={`cl-theme${on ? ' on' : ''}`} onClick={() => onChange({ ...value, thematique: th })}>
                  <ThematiqueThumb th={th} />
                  <span className="cl-theme-name">{on && <Check size={14} strokeWidth={3} aria-hidden="true" />}{th.name}</span>
                  <small>{th.description}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </fieldset>
    </div>
  );
}
