import * as matchers from '@testing-library/jest-dom/matchers';
import '@testing-library/jest-dom/vitest'; // tipos de los matchers
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

// Registro explícito con el `expect` de este worker: con solo el import de arriba, a veces
// (varios workers arrancando a la vez) los matchers no quedaban registrados
// ("Invalid Chai property: toHaveClass").
expect.extend(matchers);

afterEach(() => cleanup());
