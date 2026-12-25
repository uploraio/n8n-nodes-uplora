import type { IDataObject, INodeExecutionData } from 'n8n-workflow';
import type { Turn } from '../helpers/turn';

/** What an operation gives for one item: an answer, several, or an answer with a file. */
export type Given = IDataObject | IDataObject[] | { json: IDataObject; binary: INodeExecutionData['binary'] };

/** What each operation of a resource does, by its name in the form. */
export type Operations = Record<string, (turn: Turn) => Promise<Given>>;
