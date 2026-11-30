package com.lbc_plot.resource.dao;

import com.lbc_plot.common.util.ColorUtils;
import com.lbc_plot.common.util.TagUtils;
import com.lbc_plot.resource.model.MyCharacter;

import org.jdbi.v3.core.mapper.RowMapper;
import org.jdbi.v3.core.statement.StatementContext;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

/**
 * MyCharacter行映射器
 * 将数据库行映射到MyCharacter对象
 */
public class MyCharacterMapper implements RowMapper<MyCharacter> {

    @Override
    public MyCharacter map(ResultSet rs, StatementContext ctx) throws SQLException {
        MyCharacter character = new MyCharacter();

        // 基本属性
        character.setCharacterID(rs.getString("character_id"));
        character.setCharacterName(rs.getString("character_name"));
        character.setHeight(rs.getInt("height"));
        character.setFaction(rs.getString("faction"));

        // 颜色属性 - 从字符串转换为Color对象
        String colorBgStr = rs.getString("color_bg");
        if (colorBgStr != null && !colorBgStr.isEmpty()) {
            character.setColorBg(ColorUtils.stringToColor(colorBgStr));
        }

        String colorTextStr = rs.getString("color_text");
        if (colorTextStr != null && !colorTextStr.isEmpty()) {
            character.setColorText(ColorUtils.stringToColor(colorTextStr));
        }

        // 名片图片路径
        character.setCharacterCardImagePath(rs.getString("character_card_image_path"));

        // 角色标签：库里是 JSON 字符串数组（见 TagUtils）。
        // 以前这里直接写死成空列表，是"标签保存后刷新就丢"的另一半原因：
        // 即便数据库里有值，接口返回给前端的也永远是 []。
        character.setTags(readTags(rs));

        // 初始化空列表，避免空指针异常
        character.setPortraits(new ArrayList<>());

        return character;
    }

    /**
     * @function 从结果集读取角色标签
     *
     * <p>单独抽出来是因为有两类查询：{@code SELECT *} 自带 tags 列，
     * 而分享/导出路径走的老映射器可能面对尚未补列的老库。
     * 列不存在时返回空列表而不是抛异常 —— 一个历史库不该让整个角色列表接口 500。
     *
     * @param rs 当前行
     * @return 标签列表（不为 null）
     */
    public static List<String> readTags(ResultSet rs) {
        try {
            return TagUtils.fromJson(rs.getString("tags"));
        } catch (SQLException e) {
            // 老库还没执行 ALTER TABLE：当作没有标签
            return new ArrayList<>();
        }
    }
}
