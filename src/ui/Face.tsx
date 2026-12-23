import type { FaceParams } from '../core/types';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import { usePhotos } from './photos';

/** SVG renderer for the parametric face system. Pass a coach as `of` and a photo you picked takes its place. */
export function Face({ of, ...rest }: { face: FaceParams; size?: number; jersey?: string; of?: { firstName: string; lastName: string } }) {
  const photo = usePhotos((s) => (of ? s.byName[`${of.firstName} ${of.lastName}`] : undefined));
  if (photo) return <img className="face photo" src={photo} width={rest.size ?? 72} height={rest.size ?? 72} alt="" />;
  return <DrawnFace {...rest} />;
}

function DrawnFace({ face, size = 72, jersey }: { face: FaceParams; size?: number; jersey?: string }) {
  const skin = SKIN_TONES[face.skin] ?? SKIN_TONES[3];
  const hair = HAIR_COLORS[face.hairColor] ?? HAIR_COLORS[0];
  const shade = darken(skin, 0.18);
  const w = 34 + face.shape * 10 + face.build * 4; // head half-width basis
  const jawW = w * (0.62 + face.jaw * 0.25);
  const cx = 60;
  const top = 26;
  const chin = 104 + face.build * 3;
  const eyeY = 62;
  const eyeDx = 13 + face.eyes * 4;
  const browY = eyeY - 9;
  const browT = 1.6 + face.eyebrows * 2.4;
  const noseL = 8 + face.nose * 7;
  const mouthW = 9 + face.mouth * 7;
  const earR = 5 + face.ears * 3;
  const wrinkles = face.age >= 45;
  const hairlineY = top + 4 + face.hairline * 14;
  const shirt = jersey ?? '#2C3440';

  const headPath = `M ${cx - w / 2} ${top + 30}
    Q ${cx - w / 2} ${top} ${cx} ${top}
    Q ${cx + w / 2} ${top} ${cx + w / 2} ${top + 30}
    L ${cx + jawW / 2} ${chin - 14}
    Q ${cx} ${chin + 6} ${cx - jawW / 2} ${chin - 14} Z`;

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-hidden="true" className="face">
      <rect width="120" height="120" fill="var(--face-bg)" />
      {/* shoulders */}
      <path d={`M 14 120 Q 18 ${chin + 6} 44 ${chin + 2} L 76 ${chin + 2} Q 102 ${chin + 6} 106 120 Z`} fill={shirt} />
      <path d={`M ${cx - 10} ${chin - 6} L ${cx + 10} ${chin - 6} L ${cx + 9} ${chin + 6} Q ${cx} ${chin + 12} ${cx - 9} ${chin + 6} Z`} fill={shade} />
      {/* ears */}
      <circle cx={cx - w / 2 - 1} cy={eyeY + 4} r={earR} fill={shade} />
      <circle cx={cx + w / 2 + 1} cy={eyeY + 4} r={earR} fill={shade} />
      {/* back hair for big styles */}
      {face.hairStyle === 6 && <ellipse cx={cx} cy={top + 18} rx={w / 2 + 9} ry={26} fill={hair} />}
      {face.hairStyle === 7 && (
        <g fill={hair}>
          {[-1, -0.6, -0.2, 0.2, 0.6, 1].map((t) => (
            <rect key={t} x={cx + t * (w / 2 + 2) - 3} y={top + 2} width={6} height={52} rx={3} />
          ))}
        </g>
      )}
      <path d={headPath} fill={skin} />
      {/* hair */}
      <Hair style={face.hairStyle} color={hair} cx={cx} top={top} w={w} hairlineY={hairlineY} />
      {/* brows */}
      <g stroke={face.hairColor >= 7 ? '#8C8C8C' : darken(hair, -0.05)} strokeWidth={browT} strokeLinecap="round">
        <line x1={cx - eyeDx - 6} y1={browY + 1} x2={cx - eyeDx + 6} y2={browY - 1} />
        <line x1={cx + eyeDx - 6} y1={browY - 1} x2={cx + eyeDx + 6} y2={browY + 1} />
      </g>
      {/* eyes */}
      <g fill="#1B1B1F">
        <ellipse cx={cx - eyeDx} cy={eyeY} rx={2.6 + face.eyes} ry={2.2} />
        <ellipse cx={cx + eyeDx} cy={eyeY} rx={2.6 + face.eyes} ry={2.2} />
      </g>
      {wrinkles && (
        <g stroke={shade} strokeWidth={1} fill="none">
          <path d={`M ${cx - eyeDx - 9} ${eyeY + 2} l -3 2`} />
          <path d={`M ${cx + eyeDx + 9} ${eyeY + 2} l 3 2`} />
          <path d={`M ${cx - 12} ${browY - 8} q 12 -3 24 0`} />
        </g>
      )}
      {/* nose */}
      <path d={`M ${cx} ${eyeY + 2} L ${cx - 3 - face.nose * 3} ${eyeY + 2 + noseL} L ${cx + 2} ${eyeY + 3 + noseL}`} stroke={shade} strokeWidth={2} fill="none" strokeLinejoin="round" />
      {/* facial hair */}
      <FacialHair style={face.facialHair} color={hair} cx={cx} mouthY={eyeY + noseL + 12} chin={chin} jawW={jawW} />
      {/* mouth */}
      <path d={`M ${cx - mouthW / 2} ${eyeY + noseL + 12} Q ${cx} ${eyeY + noseL + 15} ${cx + mouthW / 2} ${eyeY + noseL + 12}`} stroke="#5A2E26" strokeWidth={2.2} fill="none" strokeLinecap="round" />
      {/* glasses */}
      {face.glasses > 0 && (
        <g stroke="#202020" strokeWidth={face.glasses === 2 ? 3 : 1.4} fill="none">
          <rect x={cx - eyeDx - 8} y={eyeY - 6} width={16} height={11} rx={3} />
          <rect x={cx + eyeDx - 8} y={eyeY - 6} width={16} height={11} rx={3} />
          <line x1={cx - eyeDx + 8} y1={eyeY - 2} x2={cx + eyeDx - 8} y2={eyeY - 2} />
        </g>
      )}
    </svg>
  );
}

function Hair({ style, color, cx, top, w, hairlineY }: { style: number; color: string; cx: number; top: number; w: number; hairlineY: number }) {
  const l = cx - w / 2;
  const r = cx + w / 2;
  switch (style) {
    case 0:
      return null;
    case 1: // buzz
      return <path d={`M ${l} ${top + 26} Q ${l} ${top - 1} ${cx} ${top - 1} Q ${r} ${top - 1} ${r} ${top + 26} Q ${cx} ${hairlineY - 2} ${l} ${top + 26} Z`} fill={color} opacity={0.75} />;
    case 3: // fade: dark top, lighter sides
      return (
        <g>
          <path d={`M ${l + 2} ${top + 24} Q ${l} ${top - 4} ${cx} ${top - 5} Q ${r} ${top - 4} ${r - 2} ${top + 24} Q ${cx} ${hairlineY - 4} ${l + 2} ${top + 24} Z`} fill={color} opacity={0.45} />
          <path d={`M ${l + 8} ${top + 12} Q ${cx} ${top - 9} ${r - 8} ${top + 12} Q ${cx} ${hairlineY - 6} ${l + 8} ${top + 12} Z`} fill={color} />
        </g>
      );
    case 4: // waves
      return <path d={`M ${l} ${top + 24} Q ${l} ${top - 4} ${cx} ${top - 4} Q ${r} ${top - 4} ${r} ${top + 24} Q ${cx} ${hairlineY - 4} ${l} ${top + 24} Z`} fill={color} />;
    case 5: // twists
      return (
        <g fill={color}>
          {Array.from({ length: 9 }, (_, i) => (
            <circle key={i} cx={l + 4 + (i * (w - 8)) / 8} cy={top + 2 + Math.abs(4 - i) * 1.6} r={6} />
          ))}
          <path d={`M ${l} ${top + 20} Q ${cx} ${top - 6} ${r} ${top + 20} Q ${cx} ${hairlineY - 6} ${l} ${top + 20} Z`} />
        </g>
      );
    case 6: // afro (front)
      return <path d={`M ${l - 6} ${top + 26} Q ${l - 8} ${top - 14} ${cx} ${top - 14} Q ${r + 8} ${top - 14} ${r + 6} ${top + 26} Q ${cx} ${hairlineY - 6} ${l - 6} ${top + 26} Z`} fill={color} />;
    case 7: // locs (front)
      return <path d={`M ${l - 2} ${top + 22} Q ${l} ${top - 6} ${cx} ${top - 6} Q ${r} ${top - 6} ${r + 2} ${top + 22} Q ${cx} ${hairlineY - 4} ${l - 2} ${top + 22} Z`} fill={color} />;
    case 8: // swept
      return <path d={`M ${l - 1} ${top + 26} Q ${l - 2} ${top - 6} ${cx + 6} ${top - 6} Q ${r + 3} ${top - 2} ${r} ${top + 22} Q ${cx + 10} ${hairlineY - 8} ${cx - 8} ${hairlineY} Q ${l + 6} ${hairlineY + 2} ${l - 1} ${top + 26} Z`} fill={color} />;
    case 2:
    default: // short
      return <path d={`M ${l} ${top + 24} Q ${l} ${top - 4} ${cx} ${top - 4} Q ${r} ${top - 4} ${r} ${top + 24} Q ${r - 6} ${hairlineY} ${cx} ${hairlineY - 2} Q ${l + 6} ${hairlineY} ${l} ${top + 24} Z`} fill={color} />;
  }
}

function FacialHair({ style, color, cx, mouthY, chin, jawW }: { style: number; color: string; cx: number; mouthY: number; chin: number; jawW: number }) {
  if (style === 0) return null;
  if (style === 1) return <path d={`M ${cx - jawW / 2} ${chin - 18} Q ${cx} ${chin + 6} ${cx + jawW / 2} ${chin - 18} L ${cx + jawW / 2 - 4} ${mouthY - 4} Q ${cx} ${mouthY + 4} ${cx - jawW / 2 + 4} ${mouthY - 4} Z`} fill={color} opacity={0.22} />;
  const mustache = <path d={`M ${cx - 10} ${mouthY - 1} Q ${cx} ${mouthY - 7} ${cx + 10} ${mouthY - 1} Q ${cx} ${mouthY - 3} ${cx - 10} ${mouthY - 1} Z`} fill={color} />;
  if (style === 2) return mustache;
  if (style === 3)
    return (
      <g>
        {mustache}
        <path d={`M ${cx - 7} ${mouthY + 4} Q ${cx} ${chin + 2} ${cx + 7} ${mouthY + 4} Q ${cx} ${mouthY + 9} ${cx - 7} ${mouthY + 4} Z`} fill={color} />
      </g>
    );
  return (
    <g>
      {mustache}
      <path d={`M ${cx - jawW / 2} ${chin - 22} Q ${cx} ${chin + 8} ${cx + jawW / 2} ${chin - 22} L ${cx + jawW / 2 - 3} ${mouthY - 2} Q ${cx} ${mouthY + 6} ${cx - jawW / 2 + 3} ${mouthY - 2} Z`} fill={color} opacity={0.9} />
    </g>
  );
}

function darken(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 - amt))));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
