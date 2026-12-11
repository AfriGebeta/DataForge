type Props = {
  hours: number;
  onChange: (value: number) => void;
};

export default function TileBuildCard({ hours, onChange }: Props) {
  return (
    <div className="card">
      <div className="ch">
        <span className="ct">
          <i className="ti ti-map-2" style={{ fontSize: 14, marginRight: 5 }} />
          Tile Build Time
        </span>
      </div>
      <div className="fg">
        <div className="fl">Hours between automatic checks for map changes</div>
        <input
          type="number"
          min={0}
          max={720}
          step={1}
          value={hours}
          onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
        />
        <div className="fh">
          Every N hours the tile worker checks whether the map data changed and rebuilds the tiles only if it did.
          0 turns the automatic check off. Edits appear on the map after the next check; &ldquo;Sync tile&rdquo; in the map editor builds right away.
        </div>
      </div>
    </div>
  );
}
