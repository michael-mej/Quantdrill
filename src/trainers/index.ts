import { arithmetic } from './arithmetic'
import { probabilityShort } from './probability-short'
import type { Trainer } from '../core/trainer'

export const trainers: readonly Trainer[] = [arithmetic, probabilityShort]
