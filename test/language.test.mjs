import test from 'node:test'
import assert from 'node:assert/strict'
import {translate} from '../public/language.js'

test('Campaign titles and changing funding counts switch in either direction',()=>{
 const title='Coloca un afiche por la libertad de los presos políticos'
 const en='Put up a poster calling for the release of political prisoners'
 assert.equal(translate(title,'en'),en)
 assert.equal(translate(en,'es'),title)
 assert.equal(translate('51 de 150 afiches financiados.','en'),'51 of 150 posters funded.')
 assert.equal(translate('51 of 150 posters funded.','es'),'51 de 150 afiches financiados.')
 assert.equal(translate('Leo L.','en'),'Leo L.')
})
