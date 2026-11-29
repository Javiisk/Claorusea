// translate.js
const { Client, GatewayIntentBits } = require('discord.js');
const translate = require('translate'); // Librería gratuita de Google Translate
require('dotenv').config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// Diccionario de idiomas (puedes añadir más según la API de Google)
const idiomas = {
    'esp': 'es',      // Español (Latinoamérica se maneja igual que 'es' en Google)
    'eng': 'en',      // Inglés
    'rus': 'ru',      // Ruso
    'port': 'pt',     // Portugués
    'fra': 'fr',      // Francés
    'ita': 'it',      // Italiano
    'ale': 'de'       // Alemán
};

client.on('messageCreate', async (message) => {
    // Ignorar mensajes de bots
    if (message.author.bot) return;

    // Verificar si el mensaje empieza con "@translate "
    if (!message.content.startsWith('@translate ')) return;

    // Extraer el idioma del mensaje (ej: "esp" de "@translate esp")
    const args = message.content.slice(11).trim().split(/ +/);
    const idiomaSolicitado = args[0]?.toLowerCase();

    // Verificar si el idioma es válido
    if (!idiomaSolicitado || !idiomas[idiomaSolicitado]) {
        return message.reply("❌ Idioma no válido. Usa: `@translate esp`, `@translate port`, `@translate rus`, etc.");
    }

    // Verificar si el mensaje es una respuesta (reply) a otro mensaje
    if (message.reference && message.reference.messageId) {
        try {
            // Obtener el mensaje original al que se está respondiendo
            const mensajeOriginal = await message.channel.messages.fetch(message.reference.messageId);
            
            // Ignorar si el mensaje original es del bot (para no traducir traducciones)
            if (mensajeOriginal.author.bot) return;

            const textoOriginal = mensajeOriginal.content;

            // Si el mensaje original está vacío (ej: solo una imagen), avisar
            if (!textoOriginal) {
                return message.reply("❌ El mensaje al que respondes no tiene texto para traducir.");
            }

            // Traducir el texto
            const textoTraducido = await translate(textoOriginal, { to: idiomas[idiomaSolicitado] });

            // Crear el mensaje de respuesta con el formato solicitado
            const respuesta = `📝 **Traducción (${idiomaSolicitado.toUpperCase()}):**\n>>> ${textoTraducido}\n\n*Translation requested by: ${message.author}*`;

            // Enviar la traducción
            await message.reply(respuesta);

            // (Opcional) Borrar el comando "@translate esp" original
            // Descomenta la línea de abajo si quieres que el comando desaparezca del chat
            // await message.delete().catch(console.error);

        } catch (error) {
            console.error("Error al traducir:", error);
            message.reply("❌ Hubo un error al intentar traducir el mensaje. Asegúrate de que el mensaje sea reciente y de que la librería esté instalada.");
        }
    } else {
        // Si el usuario escribe el comando pero no le da reply a nadie
        message.reply("⚠️ Debes hacer **Reply** (responder) a un mensaje para usar este comando.");
    }
});

client.login(process.env.DISCORD_TOKEN);