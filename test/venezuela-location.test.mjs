import test from 'node:test'
import assert from 'node:assert/strict'
import {insideVenezuela} from '../public/poster-geo.js'
import {venezuelaPolygons} from '../public/venezuela-data.js'

test('the national poster job accepts public places on the mainland and populated islands', () => {
  for (const [place, lat, lng] of [
    ['Caracas', 10.50, -66.91], ['Maracaibo', 10.64, -71.63],
    ['San Cristóbal', 7.7667, -72.22], ['Maracay', 10.24, -67.59],
    ['La Asunción on Margarita', 11.03, -63.86],
    ['Gran Roque town', 11.9478564, -66.6765580],
  ]) assert.equal(insideVenezuela(lat, lng, 50), true, place)
})

test('adding Gran Roque accepts only land and keeps GPS accuracy and existing borders intact', () => {
  const [coast] = venezuelaPolygons.at(-1)
  assert.deepEqual(coast[0], coast.at(-1))
  const [lng, lat] = coast[0]
  for (const [y, x, radius] of [
    [lat, lng, 5], [11.9478564, -66.6765580, 2500], [11.94, -66.68, 10],
    [12.52, -70.04, 20], [7.89, -72.50, 20], [37.79, -122.45, 10],
    [11.9478564, -66.6765580, NaN]
  ]) assert.equal(insideVenezuela(y, x, radius), false)
})
