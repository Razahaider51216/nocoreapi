import { GET as apiGet } from '../../[action]/route';
export function GET(req:Request){return apiGet(req,{params:Promise.resolve({action:'line-status'})});}
