import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'
import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Protocol, PMTiles, FetchSource } from 'pmtiles'
import { layers, namedFlavor } from '@protomaps/basemaps'
import { api, apiUrl } from '../lib/api.js'
import { locationState, MAP_BOUNDS } from '../../../shared/tracking.js'
import 'maplibre-gl/dist/maplibre-gl.css'

const protocol = new Protocol()
maplibregl.setWorkerUrl(workerUrl)
maplibregl.addProtocol('pmtiles', protocol.tile)
const empty = { type: 'FeatureCollection', features: [] }

export default function TrackingMap({
  employees,
  employeeId,
  points,
  historyId,
  onSelect,
  now,
}) {
  const { language } = useLanguage()

  const container = useRef(null)
  const map = useRef(null)
  const markers = useRef([])
  const fitted = useRef('')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setReady(false)
    fitted.current = ''
    const controller = new AbortController()
    let observer
    async function create() {
      try {
        const config = await api('/maps/config', { signal: controller.signal })
        if (controller.signal.aborted) return
        if (!config.available) {
          setError(
            'Regional map tiles are not installed yet. Employee locations and history are still available below.',
          )
          return
        }
        const base = new URL(apiUrl('/maps/'), window.location.href).href
        protocol.add(
          new PMTiles(
            new FetchSource(
              `${base}${config.archive}`,
              new Headers(),
              'include',
            ),
          ),
        )
        const flavor = namedFlavor('light')
        const basemapLayers = layers('basemap', flavor, { lang: language })
        const [west, south, east, north] = config.bounds
        const instance = new maplibregl.Map({
          container: container.current,
          locale: {
            'Map.Title': t('Map'),
            'Marker.Title': t('Map marker'),
            'NavigationControl.ZoomIn': t('Zoom in'),
            'NavigationControl.ZoomOut': t('Zoom out'),
            'NavigationControl.ResetBearing': t('Reset map orientation'),
            'AttributionControl.ToggleAttribution': t('Show map attribution'),
            'ScaleControl.Meters': t('m'),
            'ScaleControl.Kilometers': t('km'),
          },
          center: [31.4, 30.02],
          zoom: 9,
          minZoom: 7,
          maxZoom: 19,
          style: {
            version: 8,
            glyphs: `${base}${config.glyphs}`,
            sprite: `${base}${config.sprite}`,
            sources: {
              coverage: {
                type: 'geojson',
                data: {
                  type: 'Polygon',
                  coordinates: [
                    [
                      [west, south],
                      [east, south],
                      [east, north],
                      [west, north],
                      [west, south],
                    ],
                  ],
                },
              },
              basemap: {
                type: 'vector',
                url: `pmtiles://${base}${config.archive}`,
                attribution: `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© ${t('OpenStreetMap contributors')}</a> · <a href="https://protomaps.com">Protomaps</a>`,
              },
            },
            layers: [
              basemapLayers[0],
              {
                id: 'inland-region',
                type: 'fill',
                source: 'coverage',
                paint: { 'fill-color': flavor.earth },
              },
              ...basemapLayers.slice(1),
            ],
          },
          transformRequest: (url) => ({ url, credentials: 'include' }),
          attributionControl: { compact: true },
        })
        map.current = instance
        instance.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          'top-right',
        )
        instance.addControl(new maplibregl.ScaleControl(), 'bottom-left')
        instance.on('error', () => {
          if (!controller.signal.aborted)
            setError(
              'The map could not load completely. Check the connection and generated map files.',
            )
        })
        instance.on('load', () => {
          instance.addSource('route', { type: 'geojson', data: empty })
          instance.addLayer({
            id: 'route',
            type: 'line',
            source: 'route',
            paint: {
              'line-color': '#3a7250',
              'line-width': 4,
              'line-opacity': 0.8,
            },
            layout: { 'line-join': 'round', 'line-cap': 'round' },
          })
          setReady(true)
        })
        observer = new ResizeObserver(() => instance.resize())
        observer.observe(container.current)
      } catch (error) {
        if (!controller.signal.aborted) setError(error.message)
      }
    }
    void create()
    return () => {
      controller.abort()
      observer?.disconnect()
      markers.current.forEach((marker) => marker.remove())
      map.current?.remove()
      map.current = null
    }
  }, [language])

  useEffect(() => {
    if (!ready) return
    markers.current.forEach((marker) => marker.remove())
    markers.current = employees.flatMap((employee) => {
      const point = employee.session?.lastPoint
      if (!point) return []
      const state = locationState(employee.session, now)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `employee-map-marker ${state} ${employee.employeeId === employeeId ? 'selected' : ''}`
      button.setAttribute(
        'aria-label',
        t('{name}, {state} location', {
          name: employee.employeeName,
          state: t(state),
        }),
      )
      button.title = employee.employeeName
      button.textContent = employee.employeeName.slice(0, 1).toUpperCase()
      button.addEventListener('click', () => onSelect(employee.employeeId))
      return [
        new maplibregl.Marker({ element: button })
          .setLngLat(point.location.coordinates)
          .addTo(map.current),
      ]
    })
  }, [ready, employees, employeeId, onSelect, now, language])

  useEffect(() => {
    if (!ready) return
    const segments = []
    let segment = []
    let previous
    for (const point of points) {
      if (
        previous &&
        new Date(point.recordedAt) - new Date(previous.recordedAt) > 90000
      ) {
        if (segment.length > 1) segments.push(segment)
        segment = []
      }
      segment.push(point.location.coordinates)
      previous = point
    }
    if (segment.length > 1) segments.push(segment)
    map.current.getSource('route')?.setData({
      type: 'FeatureCollection',
      features: segments.map((coordinates) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates },
      })),
    })
  }, [ready, points])

  useEffect(() => {
    const fitKey = historyId || employeeId
    if (!ready || !fitKey || fitted.current === fitKey) return
    const coordinates = points.length
      ? points.map((point) => point.location.coordinates)
      : employees
          .filter((employee) => employee.employeeId === employeeId)
          .flatMap((employee) =>
            employee.session?.lastPoint
              ? [employee.session.lastPoint.location.coordinates]
              : [],
          )
    if (coordinates.length) {
      const bounds = coordinates.reduce(
        (bounds, coordinate) => bounds.extend(coordinate),
        new maplibregl.LngLatBounds(),
      )
      map.current.fitBounds(bounds, { padding: 60, maxZoom: 15, duration: 400 })
      fitted.current = fitKey
    }
  }, [ready, employees, employeeId, historyId, points])
  return (
    <div className="tracking-map-frame">
      <div
        className="tracking-map"
        ref={container}
        role="region"
        aria-label={t('Employee location map')}
      />
      {error && (
        <p className="tracking-map-message" role="status">
          {t(error)}
        </p>
      )}
      <button
        type="button"
        className="tracking-map-reset secondary-button"
        onClick={() => {
          const [west, south, east, north] = MAP_BOUNDS
          map.current?.fitBounds(
            [
              [west, south],
              [east, north],
            ],
            { padding: 20 },
          )
          fitted.current = ''
        }}
      >
        {t('Show service area')}
      </button>
    </div>
  )
}
