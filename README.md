# NG Call

Primeira versão funcional de um site de chamadas e comunidades, com visual preto e branco.

## O que já está incluído
- Cadastro e login com e-mail e senha (senha armazenada com hash).
- ID público aleatório no formato `ng_1234`.
- Comunidades, convite por link, chat em tempo real.
- Agendamento de reuniões dentro de comunidades.
- Salas de chamada por link, microfone, câmera e compartilhamento de tela.
- Interface responsiva para computador e celular.

## Publicar na Render
1. Crie uma conta no GitHub e um repositório novo.
2. Extraia este projeto e envie todos os arquivos para o repositório.
3. Na Render, escolha **New + → Blueprint** e conecte o repositório.
4. A Render vai ler `render.yaml` e criar o site e o banco PostgreSQL.
5. Aguarde o deploy e abra o endereço `.onrender.com`.

Se preferir criar o serviço manualmente: use **Web Service**, Build Command `npm install`, Start Command `npm start`, e adicione um banco PostgreSQL. Configure `DATABASE_URL` com a connection string do banco e `JWT_SECRET` com uma chave aleatória longa.

## Desenvolvimento local
Requer Node.js 20 ou superior e PostgreSQL.
1. `npm install`
2. Configure `DATABASE_URL` e `JWT_SECRET` no ambiente.
3. `npm start`
4. Abra `http://localhost:3000`

## Importante sobre chamadas
A chamada usa WebRTC e sinalização Socket.IO. O navegador tenta ativar cancelamento de eco, redução de ruído e controle automático de ganho. A qualidade depende dos microfones, da rede e do navegador. O servidor STUN incluído ajuda a conectar alguns tipos de rede; para conexões mais difíceis ou grupos maiores, será necessário adicionar um servidor TURN e, para chamadas em grupo escaláveis, um SFU (por exemplo, LiveKit/mediasoup). A versão atual é uma base inicial, não substitui uma plataforma de produção auditada.

Use HTTPS (a Render fornece HTTPS) para microfone, câmera e compartilhamento de tela funcionarem fora do localhost. Nunca compartilhe sua senha. Antes de abrir para muitas pessoas, adicione moderação, denúncia/bloqueio, limites contra spam, recuperação de senha e política de privacidade.

## Observações
- Os convites de comunidade são links compartilháveis.
- Para chamar alguém, copie o link da sala exibido na própria call.
- O banco PostgreSQL mantém contas, comunidades, mensagens e reuniões entre deploys.
