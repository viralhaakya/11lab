import { useState } from 'react';
import { VoiceProfile } from '../types';

interface VoiceAvatarProps {
  voice: Pick<VoiceProfile, 'name' | 'initials' | 'avatarUrl' | 'isCloned' | 'gender'>;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VoiceAvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-[11px] rounded-lg',
  md: 'h-10 w-10 text-xs rounded-lg',
  lg: 'h-12 w-12 text-sm rounded-xl',
  xl: 'h-16 w-16 text-base rounded-xl',
};

function getMonogramTone(voice: Pick<VoiceProfile, 'name' | 'isCloned' | 'gender'>): string {
  if (voice.isCloned) {
    return 'bg-[#1D4ED8]/10 text-[#1D4ED8] border border-[#1D4ED8]/20';
  }
  const palette = [
    'bg-slate-900 text-white',
    'bg-slate-800 text-slate-50',
    'bg-sky-900 text-sky-50',
    'bg-zinc-800 text-zinc-50',
    'bg-stone-800 text-stone-50',
    'bg-indigo-950 text-indigo-50',
  ];
  let hash = 0;
  for (let i = 0; i < voice.name.length; i++) {
    hash = (hash * 31 + voice.name.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length];
}

export function VoiceAvatar({ voice, size = 'md', className = '' }: VoiceAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const sizeClass = SIZE_CLASSES[size];

  if (voice.avatarUrl && !imgFailed) {
    return (
      <div className={`${sizeClass} relative shrink-0 overflow-hidden bg-slate-200 ${className}`}>
        <img
          src={voice.avatarUrl}
          alt={`${voice.name} studio voice portrait`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} ${getMonogramTone(voice)} flex shrink-0 items-center justify-center font-semibold tracking-tight select-none ${className}`}
      aria-label={`${voice.name} avatar`}
    >
      {voice.initials.slice(0, 2).toUpperCase()}
    </div>
  );
}
