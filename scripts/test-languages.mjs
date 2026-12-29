import assert from 'node:assert/strict'
import { readLanguages, enabledLanguages } from './languages.mjs'
import { translateJsx } from './translate-jsx.mjs'

const languages = readLanguages()
for (const code of ['en', 'ru']) assert(languages.some(language => language.code === code))
assert(enabledLanguages().some(language => language.code === 'en'))
assert(enabledLanguages().some(language => language.code === 'ru'))
for (const language of enabledLanguages()) assert.doesNotThrow(() => translateJsx(language.code))
assert.equal(languages.find(language => language.code === 'ru').direction, 'ltr')
assert(languages.filter(language => !language.enabled).every(language => {
  assert.throws(() => translateJsx(language.code), /Unsupported UI locale/)
  return true
}))
console.log('Language registry and release-gate checks passed')
