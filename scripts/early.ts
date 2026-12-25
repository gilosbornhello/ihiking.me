import { readFileSync } from 'node:fs'
import { homeRoute } from '../src/links.ts'
import type { Trail } from '../src/model.ts'
import { companionOf } from '../src/places.ts'
import { largestPicture } from '../src/routes.ts'

// src/early.js with the routes it may name. picture gives the bytes of a satellite picture.
export function earlyScript(trails: Trail[], picture: (id: string) => number) {
  const routes = trails.map(({ id }) => id + (picture(id) > largestPicture ? '!' : '')).join('  ')
  const mates = Object.fromEntries(trails.flatMap(({ id }) => companionOf(id)?.id ?? []).map((id) => [companionOf(id)!.id, id]))
  const values = { HOME: homeRoute, ROUTES: ` ${routes} `, MATES: mates }
  return readFileSync(new URL('../src/early.js', import.meta.url), 'utf8')
    .replace(/^\s*\/\/.*\n/gm, '')
    .replace(/\n\s+/g, '\n')
    .replace(/\b(HOME|ROUTES|MATES)\b/g, (key) => JSON.stringify(values[key as keyof typeof values]))
}
