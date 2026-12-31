import type { CSSProperties } from "react";
import type { Placed } from "../../core/photo-times";
import { formatMoment } from "../../core/profile";
import { format } from "../../core/units";
import { pictureAt } from "../api";
import { useUnits } from "../units";

interface Props {
  photos: Placed[];
  end: number;
  moment: number;
  onShow: (id: string) => void;
}

/** The photo taken nearest to the moment, under the time it was taken. */
export function PhotoStrip({ photos, end, moment, onShow }: Props) {
  const [units] = useUnits();
  const [first, ...others] = photos;
  if (!first) return null;
  const away = ({ second }: Placed) => Math.abs(second - moment);
  const { photo, second, depthMeters } = others.reduce(
    (nearest, other) => (away(other) < away(nearest) ? other : nearest),
    first,
  );
  const taken = [
    `${formatMoment(second)} into the dive`,
    ...(depthMeters === undefined ? [] : [format(depthMeters, "depth", units)]),
  ].join(", ");
  return (
    <div className="strip">
      <p>
        Photo <span>{taken}</span>
      </p>
      <div className="strip-photo">
        <button
          type="button"
          aria-label={`Open the photo taken ${taken}`}
          style={{ "--at": second / (end || 1) } as CSSProperties}
          onClick={() => onShow(photo.id)}
        >
          <img key={photo.id} src={pictureAt(photo.id, "small")} alt="" />
        </button>
      </div>
    </div>
  );
}
