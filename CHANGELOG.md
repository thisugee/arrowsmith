# Changelog

## Unreleased

## 0.1.0

First release.

- `resolveArrowPoints` routes an arrow between its targets (rectangles, circles or any polygon, turned or not) or free points: straight through any bends, an arc through one bend, a smooth curve through several, or square elbows, stopping `gap` short of each outline.
- Ends bound at a point on an outline stay there; ends bound to a whole target slide round it to face the other end. `createArrowBinding` and the other `create*Binding` functions make a binding from where an end was dropped, and `switchArrowEnd` switches between the two.
- Previews while an end is dragged: `getAttachedEndPoint`, `previewAutoEnd`, `getArcAutoEnd`, `isWellInside`, `isDeepInside` and `getArrowEndAim`.
- A curved arrow with one bend carries its bend along as its ends move (`getDrawnArrowBends`, `arrowPointsAsDrawn`, `placeArrowBends`).
- Elbows shaped by hand: `getElbowSegmentHandles` and `moveElbowSegment`, with moved segments kept as the targets move.
- Labels on the route (`getArrowLabelPoint`, `slideElbowLabel`, `nearestArrowPosition`) and points along it (`getArrowPointAt`, `getArrowMidpoint`, `arrowPolyline`).
- The hand-drawn finish: `sketchArrow` and `sketchArrowAgain`, with even open heads at either end or both.
- The tether: `pullTether`, `tetherBend`, `bendSource` and `springRemainder`, an elastic pull on an end dragged off its target.
- SVG path data: `routePath`, `polylinePath`, `chainPath` and `sketchPath`.
