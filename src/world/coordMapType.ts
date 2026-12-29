// Source: Google Maps Platform Code Assist

/**
 * Custom Google Maps MapType that replaces default map tiles with annotated
 * tile-coordinate grid cells matching the official CoordMapType sample.
 */
export function createCoordMapType(
  tileSize: google.maps.Size,
): google.maps.MapType {
  return {
    tileSize,
    maxZoom: 19,
    minZoom: 0,
    name: 'Tile #s',
    alt: 'Tile Coordinate Map Type',
    projection: null,
    radius: 6378137,
    getTile(
      coord: google.maps.Point | null,
      zoom: number,
      ownerDocument: Document,
    ): Element {
      const div = ownerDocument.createElement('div');
      div.style.width = `${tileSize.width}px`;
      div.style.height = `${tileSize.height}px`;
      div.style.fontSize = '11px';
      div.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
      div.style.color = '#333333';
      div.style.padding = '8px';
      div.style.boxSizing = 'border-box';
      div.style.borderStyle = 'solid';
      div.style.borderWidth = '1px';
      div.style.borderColor = '#AAAAAA';
      div.style.backgroundColor = '#E5E3DF';
      div.textContent = coord ? `(${coord.x}, ${coord.y}) · z${zoom}` : `z${zoom}`;
      return div;
    },
    releaseTile(): void {
      // No external tile resources to dispose.
    },
  };
}
