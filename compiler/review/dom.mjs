// Compare decoded SWC trees, including text, comments, order and foreign nodes.
import { sync } from '../src/native.mjs';
export const parse = source => sync({op:'parse',source,document:true});
export const parseFragment = source => sync({op:'parse',source,document:false});
export const serialize = tree => JSON.stringify(tree);
