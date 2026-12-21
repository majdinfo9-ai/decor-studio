import { createContext } from 'react';
import type { Selections } from '../../../../shared/types';

/** The customer's saved choices for the project open in the editor (read-only for the designer). */
export const CustomerChoicesContext = createContext<Selections>({});
