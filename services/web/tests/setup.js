import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// jsdom does not implement scrollIntoView; the pages call it when jumping to a field.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {}

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear() })
