// NOTE: kept in sync with sister copies in the internal locize repos, port fixes both ways
const unflatten = (data, testNatural) => {
  const result = {}
  const shouldConvertArray = {}
  for (const i in data) {
    let keys = []
    if (testNatural && /( |,|\?)/.test(i)) {
      keys = [i]
    } else {
      keys = i.split('.')
    }
    // reserved segments (2026-11-05): a `__proto__` segment or a `constructor.prototype` pair would write onto
    // Object.prototype. Skipped, not thrown; a key kept whole (space, comma, ?) is not split and stays
    if (keys.some((k, j) => k === '__proto__' || (k === 'prototype' && keys[j - 1] === 'constructor'))) continue
    keys.reduce((r, e, j) => {
      const isNumber = !isNaN(Number(keys[j + 1]))
      const hasLeadingZero = isNumber && keys[j + 1].length > 1 && keys[j + 1][0] === '0'
      const tooHighNumberToBeAnArrayIndex = isNumber && Number(keys[j + 1]) > 1000
      // if assumed to be an array, but now see a key wih non number value => transform to an object
      if (Array.isArray(r[e]) && (!isNumber || hasLeadingZero || tooHighNumberToBeAnArrayIndex)) {
        r[e] = r[e].reduce((mem, item, ind) => {
          mem[ind] = item
          return mem
        }, {})
      }
      if (Array.isArray(r[e]) && r[e].length > 50) {
        const base = i.substring(0, i.indexOf(e) + e.length)
        if (Object.values(r[e]).length < (r[e].length / 2)) {
          shouldConvertArray[base] = true
        } else if (shouldConvertArray[base]) {
          delete shouldConvertArray[base]
        }
      }
      if (typeof r === 'string') {
        if (e === '' && keys.length > 2) {
          const lastPart = keys[keys.length - 2] + '.'
          const firstParts = keys.slice(0, keys.length - 2)
          let obj
          try {
            obj = firstParts.reduce((acc, p) => acc[p], result)
          } catch (err) {
            if (firstParts.indexOf('') < 0) throw err

            let navRes = result
            for (let ind = 0; ind < firstParts.length; ind++) {
              const p = firstParts[ind]
              if (typeof navRes[p] === 'object') {
                navRes = navRes[p]
              } else {
                const rest = firstParts.slice(ind).map((c) => (c === '' ? '.' : c)).join('.')
                navRes[rest] = data[i]
                break
              }
            }
          }
          // an object only: below a string, `constructor` or `toString` resolves to a built-in (2026-11-27)
          if (obj && typeof obj === 'object' && obj[lastPart] === undefined) {
            obj[lastPart] = data[i]
          }
        }
        return r
      }
      // own properties only (2026-11-27): an inherited name such as `constructor` or `toString` would hand the walk a
      // shared built-in (`Object`, `Object.prototype.toString`) to write on, and its value would be lost
      return (Object.prototype.hasOwnProperty.call(r, e) && r[e]) || (r[e] = (!isNumber || hasLeadingZero || tooHighNumberToBeAnArrayIndex) ? (keys.length - 1 === j ? data[i] : {}) : [])
    }, result)
  }
  // every array checked once more as it ends up: the check above runs before each key is added, so the gap the last key
  // of an array makes was never checked (`a.0` and `a.1000` wrote 1,001 places, 999 of them null; 2026-12-10). It only
  // adds: an array the check above marked stays marked, as before. A loop, not a recursion: a key may have thousands of
  // segments
  const toCheck = [[result, undefined]]
  while (toCheck.length) {
    const [node, path] = toCheck.pop()
    Object.keys(node).forEach((k) => {
      const child = node[k]
      if (!child || typeof child !== 'object') return
      const childPath = path === undefined ? k : `${path}.${k}`
      if (Array.isArray(child) && child.length > 50 && Object.values(child).length < (child.length / 2)) {
        shouldConvertArray[childPath] = true
      }
      toCheck.push([child, childPath])
    })
  }
  const arrsToConvert = Object.keys(shouldConvertArray)
  arrsToConvert.forEach((arrToConvert) => {
    const parts = arrToConvert.split('.')
    let pr = result
    parts.forEach((part, ind) => {
      if (ind === parts.length - 1 && Array.isArray(pr[part])) {
        pr[part] = pr[part].reduce((mem, item, ind) => {
          mem[ind] = item
          return mem
        }, {})
      } else {
        pr = pr[part]
      }
    })
  })
  return result
}

export default unflatten
