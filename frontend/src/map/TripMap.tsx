import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as MLMap,
  type MapLayerMouseEvent,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl'
// MapLibre 6 looks for its worker next to its own module, which a bundle doesn't have: ship the
// worker as a static asset and point MapLibre at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useMemo, useRef } from 'react'
import type { Checkpoint, Heatmap, RoutePlan, Trip } from '../api/types'
import { dateTime, duration } from '../lib/format'
import { truckPositionAt } from '../lib/position'
import { RISK_COLORS, ROUTE_COLORS, UNKNOWN_COLOR, riskColor, routeLetter } from '../lib/risk'
import { type CheckpointRef, forecastWindow, useTripStore } from '../state/tripStore'

setWorkerUrl(workerUrl)

// Free vector tiles, no API key (OpenFreeMap).
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

/**
 * Performance note: the heatmap source is built ONCE per trip with one property per forecast
 * hour (r0…r48). Moving the slider only swaps the `heatmap-weight` expression, so MapLibre
 * re-renders on the GPU without re-uploading any data — that's what keeps the slider smooth.
 */
function heatmapData(heatmap: Heatmap): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: heatmap.cells.map((c) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: Object.fromEntries(c.risk.map((r, h) => [`r${h}`, r ?? 0])),
    })),
  }
}

function routesData(trip: Trip): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: trip.plan.routes.map((r) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: r.geometry },
      properties: { index: r.index, recommended: r.index === trip.plan.recommended_index },
    })),
  }
}

function checkpointsData(trip: Trip): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: trip.plan.routes.flatMap((r) =>
      r.checkpoints.map((c) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [c.lon, c.lat] },
        properties: {
          route: r.index,
          cp: c.index,
          level: c.risk_level ?? -1,
          risk: c.risk ?? 'No forecast',
          mile: c.mile,
          eta: c.eta,
          wind: c.weather?.wind_mph ?? null,
          rain: c.weather?.rain_in_hr ?? null,
          snow: c.weather?.snow_in_hr ?? null,
          drivers: c.drivers.join(', '),
        },
      })),
    ),
  }
}

const riskColorExpr: ExpressionSpecification = [
  'match', ['get', 'level'],
  0, RISK_COLORS[0], 1, RISK_COLORS[1], 2, RISK_COLORS[2], 3, RISK_COLORS[3], 4, RISK_COLORS[4],
  UNKNOWN_COLOR,
]

function checkpointHtml(routeIdx: number, c: Checkpoint): string {
  const wx = c.weather
    ? `Wind ${c.weather.wind_mph} mph · Rain ${c.weather.rain_in_hr} in/h · Snow ${c.weather.snow_in_hr} in/h`
    : '<em>Beyond forecast window</em>'
  return (
    `<strong>Route ${routeLetter(routeIdx)} · mile ${c.mile.toFixed(0)}</strong> · ` +
    `<span style="color:${riskColor(c.risk_level)}">${c.risk ?? 'No forecast'}</span><br/>` +
    `ETA ${dateTime(c.eta)}<br/>${wx}` +
    (c.drivers.length ? `<br/>Driven by ${c.drivers.join(', ')}` : '')
  )
}

const LABEL_AT = [0.42, 0.58, 0.5] // where along each route its label sits, staggered

/** A small on-map summary for each route: letter, travel time and worst risk. */
function routeLabel(r: RoutePlan, recommended: boolean, onClick: () => void): Marker {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'route-label'
  el.dataset.route = String(r.index)
  const worst = r.summary.max_risk
  const worstLevel = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'].indexOf(worst)
  el.innerHTML =
    `<span class="route-label-key" style="background:${ROUTE_COLORS[r.index]}">${routeLetter(r.index)}</span>` +
    `<span>${duration(r.duration_s)}</span>` +
    `<span class="route-label-risk"><i style="background:${RISK_COLORS[worstLevel]}"></i>${worst}</span>` +
    (recommended ? '<span class="route-label-rec">Best</span>' : '')
  el.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick()
  })
  const at = r.geometry[Math.floor((r.geometry.length - 1) * LABEL_AT[r.index % LABEL_AT.length])]
  return new Marker({ element: el, anchor: 'bottom', offset: [0, -8] }).setLngLat(at)
}

function addLayers(map: MLMap) {
  map.addSource('heat', { type: 'geojson', data: EMPTY })
  map.addSource('routes', { type: 'geojson', data: EMPTY })
  map.addSource('checkpoints', { type: 'geojson', data: EMPTY })
  map.addSource('truck', { type: 'geojson', data: EMPTY })
  map.addSource('rings', { type: 'geojson', data: EMPTY })

  map.addLayer({
    id: 'heat',
    type: 'heatmap',
    source: 'heat',
    paint: {
      'heatmap-weight': ['/', ['get', 'r0'], 4],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 9, 2],
      'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 4, 30, 8, 90, 11, 220],
      'heatmap-opacity': 0.8,
      'heatmap-color': [
        'interpolate', ['linear'], ['heatmap-density'],
        0, 'rgba(0,0,0,0)',
        0.15, 'rgba(224,177,0,0.40)',
        0.4, 'rgba(240,127,30,0.60)',
        0.7, 'rgba(214,58,47,0.75)',
        1, 'rgba(155,79,192,0.85)',
      ],
    },
  })
  map.addLayer({
    id: 'routes-casing',
    type: 'line',
    source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.95 },
  })
  map.addLayer({
    id: 'routes',
    type: 'line',
    source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'index'], 0, ROUTE_COLORS[0], 1, ROUTE_COLORS[1], ROUTE_COLORS[2]],
      'line-width': 4,
      'line-opacity': 0.35,
    },
  })
  map.addLayer({
    id: 'checkpoints',
    type: 'circle',
    source: 'checkpoints',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 10, 8],
      'circle-color': riskColorExpr,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5,
    },
  })
  map.addLayer({
    id: 'rings',
    type: 'circle',
    source: 'rings',
    paint: {
      'circle-radius': ['case', ['get', 'focus'], 13, 11],
      'circle-color': 'rgba(0,0,0,0)',
      'circle-stroke-color': ['case', ['get', 'focus'], '#f2a900', '#2b3036'],
      'circle-stroke-width': ['case', ['get', 'focus'], 3, 2],
    },
  })
  map.addLayer({
    id: 'truck',
    type: 'circle',
    source: 'truck',
    paint: {
      'circle-radius': 8,
      'circle-color': '#f2a900',
      'circle-stroke-color': '#2b3036',
      'circle-stroke-width': 3,
    },
  })
}

export function TripMap() {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MLMap | null>(null)
  const loaded = useRef(false)
  const pending = useRef<((map: MLMap) => void)[]>([])
  const { trip, heatmap, selectedRoute, forecastHour, showHeatmap, selectRoute, focus, hover } = useTripStore()
  const labels = useRef<Marker[]>([])
  const focusPopup = useRef<Popup | null>(null)

  const heat = useMemo(() => (heatmap ? heatmapData(heatmap) : EMPTY), [heatmap])
  const routes = useMemo(() => (trip ? routesData(trip) : EMPTY), [trip])
  const checkpoints = useMemo(() => (trip ? checkpointsData(trip) : EMPTY), [trip])

  // Create the map once.
  useEffect(() => {
    if (!container.current) return
    const map = new MLMap({
      container: container.current,
      style: STYLE_URL,
      center: [-96, 38.5],
      zoom: 3.6,
      attributionControl: false,
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new AttributionControl({ compact: true }), 'top-left')
    map.on('load', () => {
      addLayers(map)
      loaded.current = true
      pending.current.splice(0).forEach((fn) => fn(map))
    })
    const popup = new Popup({ closeButton: false, offset: 12 })
    map.on('mouseenter', 'checkpoints', (e: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer'
      const f = e.features?.[0]
      const t = useTripStore.getState().trip
      if (!f || !t) return
      const { route, cp } = f.properties as { route: number; cp: number }
      const c = t.plan.routes.find((r) => r.index === route)?.checkpoints[cp]
      if (!c) return
      popup.setLngLat([c.lon, c.lat]).setHTML(checkpointHtml(route, c)).addTo(map)
    })
    map.on('click', 'checkpoints', (e: MapLayerMouseEvent) => {
      const p = e.features?.[0]?.properties as { route: number; cp: number } | undefined
      if (p) useTripStore.getState().setFocus({ route: Number(p.route), index: Number(p.cp), from: 'map' })
    })
    map.on('mouseleave', 'checkpoints', () => {
      map.getCanvas().style.cursor = ''
      popup.remove()
    })
    map.on('click', 'routes', (e: MapLayerMouseEvent) => {
      const idx = e.features?.[0]?.properties?.index
      if (idx != null) selectRoute(Number(idx))
    })
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      loaded.current = false
    }
  }, [selectRoute])

  // Run `fn` now if the style is ready, otherwise as soon as it is.
  const whenReady = (fn: (map: MLMap) => void) => {
    const map = mapRef.current
    if (!map) return
    if (loaded.current) fn(map)
    else pending.current.push(fn)
  }

  // The heatmap arrives after the routes: upload it on its own, without moving the view.
  useEffect(() => {
    whenReady((map) => (map.getSource('heat') as GeoJSONSource).setData(heat))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heat])

  // New trip → push data and fit the view to the routes.
  useEffect(() => {
    whenReady((map) => {
      ;(map.getSource('routes') as GeoJSONSource).setData(routes)
      ;(map.getSource('checkpoints') as GeoJSONSource).setData(checkpoints)
      if (!trip) return
      const bounds = new LngLatBounds()
      trip.plan.routes.forEach((r) => r.geometry.forEach((c) => bounds.extend(c)))
      map.fitBounds(bounds, { padding: 60, duration: 800 })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, checkpoints])

  // Selected route stands out; checkpoints of other routes fade.
  useEffect(() => {
    whenReady((map) => {
      const sel = selectedRoute ?? -1
      map.setPaintProperty('routes', 'line-opacity', ['case', ['==', ['get', 'index'], sel], 1, 0.35])
      map.setPaintProperty('routes', 'line-width', ['case', ['==', ['get', 'index'], sel], 6, 4])
      map.setPaintProperty('checkpoints', 'circle-opacity', ['case', ['==', ['get', 'route'], sel], 1, 0.25])
      map.setPaintProperty('checkpoints', 'circle-stroke-opacity', ['case', ['==', ['get', 'route'], sel], 1, 0.25])
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoute, routes])

  // Slider → swap the weight expression (no data upload) and move the truck marker.
  useEffect(() => {
    whenReady((map) => {
      map.setPaintProperty('heat', 'heatmap-weight', ['/', ['get', `r${forecastHour}`], 4])
      map.setLayoutProperty('heat', 'visibility', showHeatmap ? 'visible' : 'none')
      const route = trip?.plan.routes.find((r) => r.index === selectedRoute)
      const when = trip ? new Date(new Date(forecastWindow(trip).base_time).getTime() + forecastHour * 3_600_000) : null
      const pos = route && when ? truckPositionAt(route.checkpoints, when) : null
      ;(map.getSource('truck') as GeoJSONSource).setData(
        pos
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: pos }, properties: {} }] }
          : EMPTY,
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forecastHour, showHeatmap, selectedRoute, trip])

  // Route labels: one marker per route, rebuilt per trip; the selected one is emphasised.
  useEffect(() => {
    whenReady((map) => {
      labels.current.forEach((m) => m.remove())
      labels.current = trip
        ? trip.plan.routes.map((r) =>
            routeLabel(r, r.index === trip.plan.recommended_index, () => selectRoute(r.index)).addTo(map),
          )
        : []
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip])
  useEffect(() => {
    labels.current.forEach((m) => {
      const el = m.getElement()
      el.classList.toggle('is-selected', Number(el.dataset.route) === selectedRoute)
    })
  }, [selectedRoute, trip])

  // Rings: the focused checkpoint (amber) and the one pointed at in the sidebar (dark).
  useEffect(() => {
    whenReady((map) => {
      const find = (ref: CheckpointRef | null) =>
        ref ? trip?.plan.routes.find((r) => r.index === ref.route)?.checkpoints[ref.index] : undefined
      const feats: GeoJSON.Feature[] = []
      const f = find(focus)
      const h = find(hover)
      if (h && h !== f) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [h.lon, h.lat] }, properties: { focus: false } })
      if (f) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [f.lon, f.lat] }, properties: { focus: true } })
      ;(map.getSource('rings') as GeoJSONSource).setData({ type: 'FeatureCollection', features: feats })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, hover, trip])

  // Focus: pinned popup; when the sidebar asked, fly there.
  useEffect(() => {
    whenReady((map) => {
      focusPopup.current?.remove()
      if (!focus || !trip) return
      const c = trip.plan.routes.find((r) => r.index === focus.route)?.checkpoints[focus.index]
      if (!c) return
      focusPopup.current = new Popup({ offset: 14, closeOnClick: false })
        .setLngLat([c.lon, c.lat])
        .setHTML(checkpointHtml(focus.route, c))
        .addTo(map)
      focusPopup.current.on('close', () => {
        if (useTripStore.getState().focus === focus) useTripStore.getState().setFocus(null)
      })
      if (focus.from === 'list') map.easeTo({ center: [c.lon, c.lat], zoom: Math.max(map.getZoom(), 6.5), duration: 700 })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, trip])

  return <div ref={container} className="h-full w-full" aria-label="Trip map" />
}
