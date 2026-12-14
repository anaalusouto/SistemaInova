import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
export default defineConfig({root:path.resolve('tests/login-ui'),server:{host:'127.0.0.1',port:8096,strictPort:true,fs:{allow:[path.resolve('.')]}},plugins:[{name:'autenticacao-ficticia',enforce:'pre',resolveId(id){if(id.endsWith('/usuarios.server'))return path.resolve('tests/login-ui/servidor-ficticio.ts');}},react()]});
