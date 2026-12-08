import React from 'react';
import {
  BookOpen,
  Cpu,
  FileSpreadsheet,
  Flame,
  Globe,
  Mic,
  Music,
  Sparkles,
  Tv,
  Zap,
} from 'lucide-react';
import type { EngineIconKey } from '../types.ts';

interface EngineIconProps {
  iconKey?: EngineIconKey;
  className?: string;
}

export const EngineIcon: React.FC<EngineIconProps> = ({
  iconKey = 'tv',
  className = 'h-4 w-4',
}) => {
  switch (iconKey) {
    case 'music':
      return <Music className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={className} />;
    case 'cpu':
      return <Cpu className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'tv':
    default:
      return <Tv className={className} />;
  }
};
