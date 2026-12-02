// utils/translateHandler.js
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { translate } from '@vitalets/google-translate-api';

// Memoria temporal para guardar el texto. (Si Render se reinicia, se borra).
const textoParaTraducir = new Map();

// 1. Función para crear los botones cuando alguien escribe @translate
export async function handleTranslateCommand(message) {
    if (!message.reference || !message.reference.messageId) {
        return message.reply("⚠️ Debes hacer **Reply** (responder) a un mensaje para traducirlo.");
    }

    try {
        const mensajeOriginal = await message.channel.messages.fetch(message.reference.messageId);
        const textoOriginal = mensajeOriginal.content;

        if (!textoOriginal) {
            return message.reply("❌ El mensaje original no tiene texto para traducir.");
        }

        // Botones con banderas
        const btnEspañol = new ButtonBuilder()
            .setCustomId('trans_es')
            .setEmoji('🇲🇽') // México
            .setStyle(ButtonStyle.Secondary);

        const btnRuso = new ButtonBuilder()
            .setCustomId('trans_ru')
            .setEmoji('🇷🇺') // Rusia
            .setStyle(ButtonStyle.Secondary);

        const row = new ActionRowBuilder().addComponents(btnEspañol, btnRuso);

        const mensajeBotones = await message.reply({
            content: `**TRANSLATE**\nSelecciona el idioma para traducir el mensaje de ${mensajeOriginal.author}:`,
            components: [row]
        });

        // Guardamos el texto original asociado al mensaje de los botones
        textoParaTraducir.set(mensajeBotones.id, textoOriginal);

    } catch (error) {
        console.error("Error al buscar el mensaje original:", error);
        message.reply("❌ Hubo un error al intentar leer el mensaje original.");
    }
}

// 2. Función para manejar los clics en los botones
export async function handleTranslateButton(interaction) {
    const textoOriginal = textoParaTraducir.get(interaction.message.id);

    if (!textoOriginal) {
        return interaction.reply({ 
            content: "❌ No se encontró el texto original (el bot pudo haberse reiniciado).", 
            ephemeral: true 
        });
    }

    // Botón de Español
    if (interaction.customId === 'trans_es') {
        await interaction.deferReply({ ephemeral: true });
        try {
            const res = await translate(textoOriginal, { to: 'es' });
            await interaction.editReply({ 
                content: `🇪🇸 **Español**\n\n${res.text}\n\n*Traducción solicitada por: ${interaction.user}*` 
            });
        } catch (error) {
            console.error(error);
            await interaction.editReply({ content: "❌ Error al traducir al español." });
        }
    }

    // Botón de Ruso
    if (interaction.customId === 'trans_ru') {
        await interaction.deferReply({ ephemeral: true });
        try {
            const res = await translate(textoOriginal, { to: 'ru' });
            await interaction.editReply({ 
                content: `🇷🇺 **Русский**\n\n${res.text}\n\n*Перевод запрошен: ${interaction.user}*` 
            });
        } catch (error) {
            console.error(error);
            await interaction.editReply({ content: "❌ Error al traducir al ruso." });
        }
    }
}