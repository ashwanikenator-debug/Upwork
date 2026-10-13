import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_LAYOUT, fitWorkspace, readWorkspaceLayout } from './workspace-layout.ts'

test('layout defaults and corrupt saved preferences are safe', () => {
  for (const raw of [null, '', 'broken', 'null', '{}']) assert.deepEqual(readWorkspaceLayout(raw), DEFAULT_LAYOUT)
  assert.deepEqual(readWorkspaceLayout('{"menuHidden":"false","listWidth":"500","detailsWidth":null}'), DEFAULT_LAYOUT)
})

test('saved user widths and hidden navigation restore with bounds', () => {
  assert.deepEqual(readWorkspaceLayout('{"menuHidden":true,"listWidth":420,"detailsWidth":280}'), {
    menuHidden: true, detailsHidden: false, listWidth: 420, detailsWidth: 280,
  })
  assert.deepEqual(readWorkspaceLayout('{"listWidth":9999,"detailsWidth":-1}'), {
    menuHidden: false, detailsHidden: false, listWidth: 560, detailsWidth: 240,
  })
})

test('details toggle persists independently and gives its width back to messages', () => {
  const layout = readWorkspaceLayout('{"detailsHidden":true,"detailsWidth":400}')
  assert.equal(layout.detailsHidden, true)
  assert.equal(layout.menuHidden, false)
  assert.equal(fitWorkspace(layout, 1400, true).detailsWidth, 0)
  assert.equal(fitWorkspace({ ...layout, detailsHidden: false }, 1400, true).detailsWidth, 400)
  assert.equal(readWorkspaceLayout('{"detailsHidden":"true"}').detailsHidden, false)
})

test('desktop fitting leaves message space when navigation or window changes', () => {
  for (const width of [1064, 1200, 1600]) {
    const fit = fitWorkspace({ ...DEFAULT_LAYOUT, listWidth: 560, detailsWidth: 440 }, width, true)
    assert.ok(width - fit.listWidth - fit.detailsWidth >= 320)
    assert.ok(fit.listWidth >= 280 && fit.listWidth <= 560)
    assert.ok(fit.detailsWidth >= 240 && fit.detailsWidth <= 440)
  }
})

test('hidden details reserve no width and larger workspace restores preferred widths', () => {
  const saved = { ...DEFAULT_LAYOUT, listWidth: 550 }
  const narrow = fitWorkspace(saved, 808, false)
  assert.equal(narrow.detailsWidth, 0)
  assert.equal(narrow.listWidth, 488)
  assert.equal(fitWorkspace(saved, 1400, true).listWidth, 550)
  assert.equal(saved.listWidth, 550)
})
