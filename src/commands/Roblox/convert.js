// convert.js
const { Client, GatewayIntentBits } = require('discord.js');
require('dotenv').config();

// Configuramos el bot para que pueda leer los mensajes
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent // NECESARIO para leer lo que escriben los usuarios
    ]
});

// Diccionario de reemplazos: Dominio original -> Dominio que genera la vista previa
const fixers = {
    'tiktok.com': 'tiktokez.com',
    'twitter.com': 'vxtwitter.com',
    'x.com': 'vxtwitter.com',
    'instagram.com': 'ddinstagram.com'
};

// Expresión regular para detectar URLs en el texto
const urlRegex = /(https?:\/\/[^\s]+)/g;

client.once('ready', () => {
    console.log(`✅ Bot conectado como ${client.user.tag}`);
    console.log('Listo para convertir enlaces de TikTok, Twitter, X e Instagram.');
});

client.on('messageCreate', async (message) => {
    // Ignorar mensajes de otros bots (incluido él mismo)
    if (message.author.bot) return;

    // Buscar enlaces en el mensaje
    const urls = message.content.match(urlRegex);
    if (!urls) return;

    let modifiedUrls = [];
    let hasFixableUrl = false;

    // Recorrer los enlaces encontrados
    for (const url of urls) {
        let newUrl = url;
        
        // Verificar si el enlace pertenece a una plataforma soportada
        for (const [original, fixer] of Object.entries(fixers)) {
            if (url.includes(original)) {
                newUrl = url.replace(original, fixer);
                hasFixableUrl = true;
                break;
            }
        }
        modifiedUrls.push(newUrl);
    }

    // Si se encontró al menos un enlace válido para convertir, enviamos la respuesta
    if (hasFixableUrl) {
        const responseText = modifiedUrls.join('\n');

        // OPCIÓN A: Enviar el enlace convertido (Discord creará la tarjeta automáticamente)
        await message.channel.send(responseText);

        // OPCIÓN B (Opcional): Borrar el mensaje original del usuario
        // Descomenta la siguiente línea si quieres que el bot borre el link original para que quede más limpio
        // await message.delete().catch(console.error); 
    }
});

// Iniciar sesión con el token guardado en el archivo .env
client.login(process.env.DISCORD_TOKEN);