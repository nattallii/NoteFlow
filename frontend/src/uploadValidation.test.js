import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_UPLOAD_SIZE_BYTES, validateUpload } from './uploadValidation.js'

test('accepts supported extensions and files at the configured size limit', () => {
  for (const name of ['score.pdf', 'score.PNG', 'score.jpg', 'score.JPEG']) {
    assert.equal(validateUpload({ name, size: MAX_UPLOAD_SIZE_BYTES }), '')
  }
})

test('rejects unsupported, empty and oversized files', () => {
  assert.match(validateUpload({ name: 'score.gif', size: 1 }), /PDF/)
  assert.match(validateUpload({ name: 'score.png', size: 0 }), /порожній/)
  assert.match(validateUpload({ name: 'score.pdf', size: MAX_UPLOAD_SIZE_BYTES + 1 }), /перевищувати/)
})
