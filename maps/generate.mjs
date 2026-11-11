import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  access,
  copyFile,
  cp,
  mkdir,
  readFile,
  rename,
  writeFile,
  glob,
  stat,
} from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { MAP_BOUNDS, MAP_REGION } from '../shared/tracking.js'

const root = dirname(fileURLToPath(import.meta.url))
const cache = join(root, '.cache')
const output = join(root, 'data')
const revision = '42ffaaa4a85a41bfcb23e43cc0f5b492a5eca123'
const osmUrl = 'https://download.geofabrik.de/africa/egypt-latest.osm.pbf'
let java = 'java'
let javac = 'javac'
let javaHome = process.env.MAPS_JAVA_HOME || ''
async function exists(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}
async function run(command, args, cwd = cache) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, ...(javaHome ? { JAVA_HOME: javaHome } : {}) },
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} exited with ${code}`)),
    )
  })
}
async function download(url, file, reuse = true) {
  if (reuse && (await exists(file))) {
    try {
      return JSON.parse(await readFile(`${file}.download.json`, 'utf8'))
    } catch {
      return { url, downloadedAt: (await stat(file)).mtime.toISOString() }
    }
  }
  console.log(`Downloading ${url}`)
  const response = await fetch(url, { signal: AbortSignal.timeout(20 * 60000) })
  if (!response.ok)
    throw new Error(`Download failed (${response.status}): ${url}`)
  await pipeline(response.body, createWriteStream(`${file}.part`))
  await rename(`${file}.part`, file)
  const metadata = {
    url,
    downloadedAt: new Date().toISOString(),
    lastModified: response.headers.get('last-modified'),
    etag: response.headers.get('etag'),
  }
  await writeFile(`${file}.download.json`, JSON.stringify(metadata))
  return metadata
}
async function hash(file) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  return digest.digest('hex')
}
async function verify() {
  const { PMTiles, FileSource } = await import('pmtiles')
  const archive = join(output, 'cairo.pmtiles')
  // FileSource is a browser Blob source; Node's Blob supports the same API.
  const pmtiles = new PMTiles(
    new FileSource(new File([await readFile(archive)], 'cairo.pmtiles')),
  )
  const header = await pmtiles.getHeader()
  const metadata = await pmtiles.getMetadata()
  const manifest = JSON.parse(
    await readFile(join(output, 'build.json'), 'utf8'),
  )
  if (
    header.maxZoom !== 15 ||
    header.tileType !== 1 ||
    !metadata.vector_layers?.some((layer) => layer.id === 'roads')
  )
    throw new Error('Archive must contain vector road tiles through zoom 15.')
  if ((await hash(archive)) !== manifest.sha256)
    throw new Error('Map archive hash does not match build.json.')
  for (const [name, longitude, latitude] of [
    ['Cairo', 31.2357, 30.0444],
    ['Giza', 31.2089, 30.0131],
    ['New Cairo', 31.475, 30.007],
    ['New Administrative Capital', 31.754, 30.019],
  ]) {
    const zoom = 14,
      scale = 2 ** zoom
    const x = Math.floor(((longitude + 180) / 360) * scale)
    const radians = (latitude * Math.PI) / 180
    const y = Math.floor(
      ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * scale,
    )
    const tile = await pmtiles.getZxy(zoom, x, y)
    if (!tile?.data.byteLength)
      throw new Error(`No generated tile found for ${name}.`)
  }
  console.log(
    `Verified ${manifest.region}; zoom ${header.minZoom}–${header.maxZoom}; SHA-256 ${manifest.sha256}`,
  )
}
if (process.argv.includes('--verify')) {
  await verify()
  process.exit(0)
}
await mkdir(cache, { recursive: true })
await mkdir(output, { recursive: true })
if (!javaHome) {
  try {
    await run('javac', ['-version'])
  } catch {
    if (process.platform !== 'linux' || process.arch !== 'x64')
      throw new Error('Install JDK 21+ or set MAPS_JAVA_HOME to its directory.')
    javaHome = join(cache, 'jdk-21.0.11+10')
    if (!(await exists(join(javaHome, 'bin/javac')))) {
      const archive = join(cache, 'jdk.tar.gz')
      await download(
        'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.11%2B10/OpenJDK21U-jdk_x64_linux_hotspot_21.0.11_10.tar.gz',
        archive,
      )
      await run('tar', ['-xzf', archive])
    }
  }
}
if (javaHome) {
  java = join(javaHome, 'bin/java')
  javac = join(javaHome, 'bin/javac')
}
await run(java, ['-version'])
const source = join(cache, `basemaps-${revision}`)
if (!(await exists(source))) {
  const archive = join(cache, 'basemaps.tar.gz')
  await download(
    `https://codeload.github.com/protomaps/basemaps/tar.gz/${revision}`,
    archive,
  )
  await run('tar', ['-xzf', archive])
}
// The official all-in-one Planetiler release includes all transitive libraries.
// Compile the pinned profile against it without depending on Maven mirrors.
const jar = join(cache, 'planetiler-0.10.2.jar')
await download(
  'https://github.com/onthegomap/planetiler/releases/download/v0.10.2/planetiler.jar',
  jar,
)
if (
  (await hash(jar)) !==
  'f310bd0413e2e4512b27f4046d418664e8e1d3bf31603c2a70e23de06c167e4d'
)
  throw new Error('Planetiler release checksum did not match.')
const classes = join(cache, 'classes')
await mkdir(classes, { recursive: true })
const sources = []
for await (const file of glob('**/*.java', {
  cwd: join(source, 'tiles/src/main/java'),
}))
  sources.push(join(source, 'tiles/src/main/java', file))
await run(javac, ['-proc:none', '-cp', jar, '-d', classes, ...sources])
await cp(join(source, 'tiles/src/main/resources'), classes, { recursive: true })
const classpath = `${classes}${delimiter}${jar}`
const osm = await download(
  osmUrl,
  join(cache, 'egypt.osm.pbf'),
  !process.argv.includes('--refresh-source'),
)
await download(
  'https://qrank.toolforge.org/download/qrank.csv.gz',
  join(cache, 'qrank.csv.gz'),
)
const [west, south, east, north] = MAP_BOUNDS
await writeFile(
  join(cache, 'coverage.geojson'),
  JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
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
    ],
  }),
)
await copyFile(
  join(root, 'GenerateCairo.java'),
  join(cache, 'GenerateCairo.java'),
)
await run(javac, [
  '-proc:none',
  '-cp',
  classpath,
  '-d',
  classes,
  'GenerateCairo.java',
])
await run(java, [
  '-Xmx3g',
  '-cp',
  classpath,
  'GenerateCairo',
  `--bounds=${MAP_BOUNDS.join(',')}`,
  '--clip=coverage.geojson',
  '--maxzoom=15',
  '--threads=2',
  '--force',
  '--nodemap-type=sparsearray',
  '--nodemap-storage=mmap',
  '--output=cairo.pmtiles',
])
// Font/icon bundle is fixed to a content-addressed upstream commit.
const assetsRevision = '028c18f713baecad011301ff7a69acc39bcc2ae7'
const assetsArchive = join(cache, 'basemaps-assets.tar.gz')
await download(
  `https://codeload.github.com/protomaps/basemaps-assets/tar.gz/${assetsRevision}`,
  assetsArchive,
)
await run('tar', ['-xzf', assetsArchive])
const assets = join(cache, `basemaps-assets-${assetsRevision}`)
await cp(join(assets, 'fonts'), join(output, 'fonts'), { recursive: true })
await cp(join(assets, 'sprites'), join(output, 'sprites'), { recursive: true })
await copyFile(join(cache, 'cairo.pmtiles'), join(output, 'cairo.pmtiles.next'))
const manifest = {
  region: MAP_REGION,
  bounds: MAP_BOUNDS,
  osmUrl,
  osm,
  osmSha256: await hash(join(cache, 'egypt.osm.pbf')),
  builtAt: new Date().toISOString(),
  generatorRevision: revision,
  assetsRevision,
  sha256: await hash(join(cache, 'cairo.pmtiles')),
}
await writeFile(
  join(output, 'build.json'),
  JSON.stringify(manifest, null, 2) + '\n',
)
await writeFile(join(output, 'assets.ready'), `${assetsRevision}\n`)
await rename(join(output, 'cairo.pmtiles.next'), join(output, 'cairo.pmtiles'))
await verify()
