import { createContext, useContext } from 'react';
import type { DataBundle } from './loadData';

const DataContext = createContext<DataBundle | null>(null);

export const DataProvider = DataContext.Provider;

export function useData(): DataBundle {
  const data = useContext(DataContext);
  if (!data) {
    throw new Error('useData() must be used inside <DataProvider> after data has loaded.');
  }
  return data;
}
