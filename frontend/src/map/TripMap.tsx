import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as MLMap,
  type MapLayerMouseEvent,
  NavigationControl,
  Popup,
} from 'maplibre-gl'
import { useEffect, useMemo, useRef } from 'react'
import type { Trip } from '../api/types'
import { dateTime } from '../lib/format'
import { truckPositionAt } from '../lib/position'
import { RISK_COLORS, ROUTE_COLORS, UNKNOWN_COLOR, riskColor } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

// Free vector tiles, no API key (OpenFreeMap).
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

/**
 * Performance note: the heatmap source is built ONCE per trip with one property per forecast
 * hour (r0…r48). Moving the slider only swaps the `heatmap-weight` expression, so MapLibre
 * re-renders on the GPU without re-uploading any data — that's what keeps the slider smooth.
 */
function heatmapData(trip: Trip): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: trip.plan.heatmap.cells.map((c) => ({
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

/** Warm the base map towards paper so it belongs to the page instead of fighting it. */
function paperTint(map: MLMap) {
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id
    try {
      if (layer.type === 'background') map.setPaintProperty(id, 'background-color', '#efe2d2')
      else if (layer.type === 'fill' && /water/.test(id)) map.setPaintProperty(id, 'fill-color', '#d3d6cc')
      else if (layer.type === 'fill' && /park|wood|grass|landcover|landuse/.test(id)) map.setPaintProperty(id, 'fill-color', '#e6d8c4')
      else if (layer.type === 'line' && /water|river/.test(id)) map.setPaintProperty(id, 'line-color', '#c8cdc2')
      else if (layer.type === 'line' && /boundary|admin/.test(id)) map.setPaintProperty(id, 'line-color', '#b5a897')
      else if (layer.type === 'symbol') map.setPaintProperty(id, 'text-color', '#6d655c')
    } catch {
      /* layer without that property: leave it */
    }
  }
}

function addLayers(map: MLMap) {
  paperTint(map)
  map.addSource('heat', { type: 'geojson', data: EMPTY })
  map.addSource('routes', { type: 'geojson', data: EMPTY })
  map.addSource('checkpoints', { type: 'geojson', data: EMPTY })
  map.addSource('truck', { type: 'geojson', data: EMPTY })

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
        0.15, 'rgba(179,138,46,0.45)',
        0.4, 'rgba(196,105,42,0.65)',
        0.7, 'rgba(165,40,31,0.78)',
        1, 'rgba(107,63,122,0.85)',
      ],
    },
  })
  map.addLayer({
    id: 'routes-casing',
    type: 'line',
    source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f4e8d9', 'line-width': 8, 'line-opacity': 0.9 },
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
      'circle-stroke-color': '#f4e8d9',
      'circle-stroke-width': 1.5,
    },
  })
  map.addLayer({
    id: 'truck',
    type: 'circle',
    source: 'truck',
    paint: {
      'circle-radius': 8,
      'circle-color': '#a5401f',
      'circle-stroke-color': '#f4e8d9',
      'circle-stroke-width': 3,
    },
  })
}

export function TripMap() {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MLMap | null>(null)
  const loaded = useRef(false)
  const pending = useRef<((map: MLMap) => void)[]>([])
  const { trip, selectedRoute, forecastHour, showHeatmap, selectRoute } = useTripStore()

  const heat = useMemo(() => (trip ? heatmapData(trip) : EMPTY), [trip])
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
    const popup = new Popup({ closeButton: false, offset: 10 })
    map.on('mouseenter', 'checkpoints', (e: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = 'pointer'
      const f = e.features?.[0]
      if (!f) return
      const p = f.properties as Record<string, string | number | null>
      const wx = p.wind == null
        ? '<em>Beyond forecast window</em>'
        : `Wind ${p.wind} mph · Rain ${p.rain} in/h · Snow ${p.snow} in/h`
      popup
        .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
        .setHTML(
          `<strong>Mile ${Number(p.mile).toFixed(0)}</strong> · <span style="color:${riskColor(Number(p.level) >= 0 ? Number(p.level) : null)}">${p.risk}</span><br/>` +
            `ETA ${dateTime(String(p.eta))}<br/>${wx}` +
            (p.drivers ? `<br/>Driven by ${p.drivers}` : ''),
        )
        .addTo(map)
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

  // New trip → push data and fit the view to the routes.
  useEffect(() => {
    whenReady((map) => {
      ;(map.getSource('heat') as GeoJSONSource).setData(heat)
      ;(map.getSource('routes') as GeoJSONSource).setData(routes)
      ;(map.getSource('checkpoints') as GeoJSONSource).setData(checkpoints)
      if (!trip) return
      const bounds = new LngLatBounds()
      trip.plan.routes.forEach((r) => r.geometry.forEach((c) => bounds.extend(c)))
      map.fitBounds(bounds, { padding: 60, duration: 800 })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heat, routes, checkpoints])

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
      const when = trip ? new Date(new Date(trip.plan.heatmap.base_time).getTime() + forecastHour * 3_600_000) : null
      const pos = route && when ? truckPositionAt(route.checkpoints, when) : null
      ;(map.getSource('truck') as GeoJSONSource).setData(
        pos
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: pos }, properties: {} }] }
          : EMPTY,
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forecastHour, showHeatmap, selectedRoute, trip])

  return <div ref={container} className="h-full w-full" aria-label="Trip map" />
}
