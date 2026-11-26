import React from 'react';
import { CtrSpriteAsset } from '../nand/ncch';

interface CtrSpritePreviewProps {
  sprite: CtrSpriteAsset;
  pixelSize?: number;
  className?: string;
}

export const CtrSpritePreview: React.FC<CtrSpritePreviewProps> = ({
  sprite,
  pixelSize = 4,
  className = '',
}) => {
  const width = (sprite.rows[0]?.length ?? sprite.width) * pixelSize;
  const height = sprite.rows.length * pixelSize;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${sprite.rows[0]?.length ?? sprite.width} ${sprite.rows.length}`}
      shapeRendering="crispEdges"
      className={className}
    >
      {sprite.rows.map((row, rIdx) =>
        Array.from(row).map((ch, cIdx) => {
          const fill = sprite.palette[ch];
          if (!fill) return null;
          return <rect key={`${rIdx}-${cIdx}`} x={cIdx} y={rIdx} width={1} height={1} fill={fill} />;
        })
      )}
    </svg>
  );
};
